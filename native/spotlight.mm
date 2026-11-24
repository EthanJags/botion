// Core Spotlight bridge for the desktop app: puts pages into the macOS Spotlight index.
// Built as a plain N-API addon (no node-gyp): see native/build.sh.
#import <Foundation/Foundation.h>
#import <CoreSpotlight/CoreSpotlight.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <node_api.h>
#include <string>

static std::string arg_string(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 1) return "";
  size_t len = 0;
  if (napi_get_value_string_utf8(env, argv[0], nullptr, 0, &len) != napi_ok) return "";
  std::string s(len, '\0');
  napi_get_value_string_utf8(env, argv[0], s.data(), len + 1, &len);
  return s;
}

static id parse_json(const std::string &s) {
  NSData *d = [NSData dataWithBytes:s.data() length:s.size()];
  return [NSJSONSerialization JSONObjectWithData:d options:0 error:nil];
}

static NSString *str(NSDictionary *o, NSString *k) {
  id v = o[k];
  return [v isKindOfClass:[NSString class]] ? v : nil;
}

// index('[{"id","title","text","path","icon"}]')
static napi_value Index(napi_env env, napi_callback_info info) {
  @autoreleasepool {
    NSArray *items = parse_json(arg_string(env, info));
    if (![items isKindOfClass:[NSArray class]]) return nullptr;
    NSMutableArray<CSSearchableItem *> *out = [NSMutableArray array];
    for (NSDictionary *o in items) {
      if (![o isKindOfClass:[NSDictionary class]] || !str(o, @"id")) continue;
      CSSearchableItemAttributeSet *a = [[CSSearchableItemAttributeSet alloc] initWithContentType:UTTypeText];
      NSString *title = str(o, @"title") ?: @"Untitled";
      NSString *icon = str(o, @"icon");
      a.title = icon.length ? [NSString stringWithFormat:@"%@ %@", icon, title] : title;
      a.displayName = a.title;
      NSString *text = str(o, @"text") ?: @"";
      NSString *path = str(o, @"path");
      a.contentDescription = path.length ? [NSString stringWithFormat:@"%@ — %@", path, text] : text;
      a.textContent = text;
      a.keywords = @[ title, @"Botion" ];
      a.kind = @"Botion page";
      CSSearchableItem *it = [[CSSearchableItem alloc] initWithUniqueIdentifier:str(o, @"id") domainIdentifier:@"pages" attributeSet:a];
      it.expirationDate = [NSDate distantFuture];
      [out addObject:it];
    }
    if (out.count)
      [[CSSearchableIndex defaultSearchableIndex] indexSearchableItems:out completionHandler:^(NSError *e) {
        if (e) NSLog(@"[spotlight] index failed: %@", e);
      }];
  }
  return nullptr;
}

// remove('["id", ...]')
static napi_value Remove(napi_env env, napi_callback_info info) {
  @autoreleasepool {
    NSArray *ids = parse_json(arg_string(env, info));
    if ([ids isKindOfClass:[NSArray class]] && ids.count)
      [[CSSearchableIndex defaultSearchableIndex] deleteSearchableItemsWithIdentifiers:ids completionHandler:^(NSError *e) {
        if (e) NSLog(@"[spotlight] remove failed: %@", e);
      }];
  }
  return nullptr;
}

static napi_value RemoveAll(napi_env env, napi_callback_info info) {
  [[CSSearchableIndex defaultSearchableIndex] deleteAllSearchableItemsWithCompletionHandler:^(NSError *e) {
    if (e) NSLog(@"[spotlight] clear failed: %@", e);
  }];
  return nullptr;
}

// count('title == "*x*"cd') -> number of this app's items matching (diagnostics; blocks up to 5s)
static napi_value Count(napi_env env, napi_callback_info info) {
  __block int64_t n = -1;
  @autoreleasepool {
    NSString *q = [NSString stringWithUTF8String:arg_string(env, info).c_str()];
    dispatch_semaphore_t sem = dispatch_semaphore_create(0);
    CSSearchQuery *query = [[CSSearchQuery alloc] initWithQueryString:q attributes:@[ @"title" ]];
    __block int64_t found = 0;
    query.foundItemsHandler = ^(NSArray<CSSearchableItem *> *items) { found += items.count; };
    query.completionHandler = ^(NSError *e) {
      n = e ? -2 : found;
      if (e) NSLog(@"[spotlight] query failed: %@", e);
      dispatch_semaphore_signal(sem);
    };
    [query start];
    dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC));
  }
  napi_value out;
  napi_create_int64(env, n, &out);
  return out;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor props[] = {
    {"index", nullptr, Index, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"remove", nullptr, Remove, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"removeAll", nullptr, RemoveAll, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"count", nullptr, Count, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, 4, props);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
