/** The open folder's file tree, beside the editor. */
import { type Folder, type FolderEntry, isDirty, isText } from "../files/folder";

export interface FolderPanelActions {
  openFile(path: string): void;
  save(): void;
  openFolder(): void;
  closeFolder(): void;
  hide(): void;
}

export class FolderPanel {
  private readonly title: HTMLElement;
  private readonly list: HTMLElement;
  private readonly saveButton: HTMLButtonElement;
  private readonly expanded = new Set<string>();
  private folder?: Folder;
  private current?: string;
  private rendering = 0;

  constructor(private readonly root: HTMLElement, private readonly actions: FolderPanelActions) {
    root.innerHTML = `
      <div class="examples-head">
        <div class="examples-row">
          <strong class="folder-title"></strong>
          <button type="button" class="small folder-hide" title="Hide the files" aria-label="Hide the files">✕</button>
        </div>
        <div class="folder-actions">
          <button type="button" class="small folder-save" title="Write all changed files (⌘S / Ctrl+S)">Save</button>
          <button type="button" class="small folder-refresh" title="Read the folder again">Refresh</button>
          <button type="button" class="small folder-other" title="Open a different folder">Other…</button>
          <button type="button" class="small folder-close" title="Close the folder and go back to the project kept in the browser">Close folder</button>
        </div>
      </div>
      <div class="examples-list" role="tree"></div>`;
    this.title = root.querySelector(".folder-title")!;
    this.list = root.querySelector(".examples-list")!;
    this.saveButton = root.querySelector(".folder-save")!;
    const on = (selector: string, action: () => void) => (root.querySelector<HTMLButtonElement>(selector)!.onclick = action);
    on(".folder-hide", () => actions.hide());
    on(".folder-save", () => actions.save());
    on(".folder-refresh", () => void this.render());
    on(".folder-other", () => actions.openFolder());
    on(".folder-close", () => actions.closeFolder());
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  show(visible: boolean): void {
    this.root.hidden = !visible;
    if (visible) void this.render();
  }

  setFolder(folder: Folder | undefined): void {
    this.folder = folder;
    this.expanded.clear();
    this.current = undefined;
    this.list.replaceChildren();
  }

  /** The file in the editor: highlighted, with its folders opened. */
  setCurrent(path: string | undefined): void {
    this.current = path;
    const parts = path?.split("/").slice(0, -1) ?? [];
    parts.forEach((_, i) => this.expanded.add(parts.slice(0, i + 1).join("/")));
    if (this.visible) void this.render();
  }

  async render(): Promise<void> {
    const folder = this.folder;
    if (!folder) return;
    const turn = ++this.rendering;
    this.title.textContent = folder.name;
    this.saveButton.disabled = folder.unsaved.length === 0;
    const rows: HTMLElement[] = [];
    const add = async (dir: string, depth: number) => {
      for (const entry of await folder.list(dir)) {
        rows.push(this.row(entry, depth));
        if (entry.directory && this.expanded.has(entry.path)) await add(entry.path, depth + 1);
      }
    };
    try {
      await add("", 0);
    } catch (e) {
      const p = document.createElement("p");
      p.className = "examples-empty";
      p.textContent = `Couldn't read the folder: ${(e as Error).message}`;
      rows.splice(0, rows.length, p);
    }
    if (turn !== this.rendering || folder !== this.folder) return; // a newer one is on its way
    if (!rows.length) {
      const p = document.createElement("p");
      p.className = "examples-empty";
      p.textContent = "This folder is empty. Open an example to put it here.";
      rows.push(p);
    }
    this.list.replaceChildren(...rows);
  }

  private row(entry: FolderEntry, depth: number): HTMLElement {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "folder-entry";
    el.setAttribute("role", "treeitem");
    el.style.paddingLeft = `${8 + depth * 14}px`;
    const open = this.folder!.files.get(entry.path);
    const mark = entry.directory ? (this.expanded.has(entry.path) ? "▾ " : "▸ ") : open && isDirty(open) ? "● " : "";
    el.textContent = `${mark}${entry.name}`;
    if (entry.directory) el.setAttribute("aria-expanded", String(this.expanded.has(entry.path)));
    else if (!isText(entry.path)) el.disabled = true;
    if (entry.path === this.current) el.setAttribute("aria-selected", "true");
    el.onclick = () => {
      if (!entry.directory) return this.actions.openFile(entry.path);
      if (!this.expanded.delete(entry.path)) this.expanded.add(entry.path);
      void this.render();
    };
    return el;
  }
}
