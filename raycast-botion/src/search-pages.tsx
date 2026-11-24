import { Action, ActionPanel, Icon, List, open } from "@raycast/api";
import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

interface Page {
  id: string;
  title: string;
  icon: string;
  path: string;
  text: string;
}

// The Botion app writes this list whenever your pages change.
const FILE = join(homedir(), "Library", "Application Support", "Botion", "pages.json");

function loadPages(): Page[] | null {
  try {
    return (JSON.parse(readFileSync(FILE, "utf8")) as { pages: Page[] }).pages;
  } catch {
    return null;
  }
}

export default function Command() {
  const pages = loadPages();
  if (!pages) {
    return (
      <List>
        <List.EmptyView
          icon={Icon.Document}
          title="No Botion pages found"
          description="Open the Botion app once so it can share its page list."
          actions={
            <ActionPanel>
              <Action title="Open Botion" icon={Icon.AppWindow} onAction={() => open("botion://open/home")} />
            </ActionPanel>
          }
        />
      </List>
    );
  }
  return (
    <List searchBarPlaceholder="Search Botion pages…">
      {pages.map((p) => {
        const link = `botion://page/${p.id}`;
        return (
          <List.Item
            key={p.id}
            title={p.title || "Untitled"}
            subtitle={p.path}
            icon={p.icon && !p.icon.includes(":") && p.icon.length <= 8 ? p.icon : Icon.Document}
            keywords={[...p.path.split(" / "), ...p.text.split(/\s+/).slice(0, 40)].filter(Boolean)}
            actions={
              <ActionPanel>
                <Action.Open title="Open in Botion" target={link} icon={Icon.ArrowRight} />
                <Action.CopyToClipboard title="Copy Page Link" content={link} />
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}
