/**
 * A folder on the user's computer (File System Access API: Chrome and Edge). Files are edited in
 * Monaco models and written back only on save. A "project" is one folder's sources: what gets
 * built when one of its files is open.
 */
import * as monaco from "monaco-editor";
import { BUILDS, dbRequest } from "../libraries/db";

// Not in TypeScript's DOM types yet.
type Permission = { mode: "readwrite" };
interface DirHandle extends FileSystemDirectoryHandle {
  queryPermission?(p: Permission): Promise<PermissionState>;
  requestPermission?(p: Permission): Promise<PermissionState>;
}
declare global {
  interface Window {
    showDirectoryPicker?(options: { mode: "readwrite"; id?: string }): Promise<FileSystemDirectoryHandle>;
  }
}

export const folderSupported = () => typeof window.showDirectoryPicker === "function";

const SOURCE = /\.(ino|c|cc|cpp|cxx|h|hpp|hh|inl|s)$/i;
const TEXT = /(\.(ino|c|cc|cpp|cxx|h|hpp|hh|inl|s|ld|txt|md|json|ya?ml|csv|ini|cfg|conf|properties|py|js|ts|html|css|sh)|(^|\/)(Makefile|LICENSE|README))$/i;
/** Project type of a folder made from an example: {"mode", "chip", "main"}. */
const META = "esp-wasm.json";
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const SAVED_KEY = "folder";

export const isSource = (path: string) => SOURCE.test(path);
export const isText = (path: string) => TEXT.test(path);
export const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
/** The project folder of a file: its own, or the one above its "src" folder (Arduino's layout). */
export const projectDirOf = (path: string) => parentOf(path).replace(/(^|\/)src(\/.*)?$/, "");

export interface FolderEntry {
  path: string;
  name: string;
  directory: boolean;
}

export interface ProjectMeta {
  mode?: string;
  chip?: string;
  main?: string;
}

export interface OpenFile {
  /** Path from the folder's root. */
  path: string;
  model: monaco.editor.ITextModel;
  /** The model's version, and the file's modification time, when last read or written. */
  savedVersion: number;
  stamp: number;
}

export const isDirty = (f: OpenFile) => f.model.getAlternativeVersionId() !== f.savedVersion;

const languageOf = (path: string) =>
  /\.c$/i.test(path) ? "c" : SOURCE.test(path) ? "cpp" : /\.md$/i.test(path) ? "markdown" : "plaintext";

export class Folder {
  /** Files opened since the folder was; their unsaved edits stay until saved or the folder is closed. */
  readonly files = new Map<string, OpenFile>();
  private readonly dirty = new Set<OpenFile>();

  constructor(readonly root: FileSystemDirectoryHandle, private readonly dirtyChanged: () => void) {}

  get name(): string {
    return this.root.name;
  }

  get unsaved(): OpenFile[] {
    return [...this.files.values()].filter(isDirty);
  }

  /** Ask the user for a folder (needs a click). */
  static pick(): Promise<FileSystemDirectoryHandle> {
    return window.showDirectoryPicker!({ mode: "readwrite", id: "esp-wasm" });
  }

  /** Remember the folder for after a reload. */
  static async remember(root: FileSystemDirectoryHandle | undefined): Promise<void> {
    await dbRequest(BUILDS, "readwrite", (s): IDBRequest => (root ? s.put(root, SAVED_KEY) : s.delete(SAVED_KEY))).catch(() => { /* best effort */ });
  }

  static remembered(): Promise<FileSystemDirectoryHandle | undefined> {
    return dbRequest<FileSystemDirectoryHandle | undefined>(BUILDS, "readonly", (s) => s.get(SAVED_KEY)).catch(() => undefined);
  }

  /** Whether the folder may be read and written; `ask` prompts the user (needs a click). */
  static async allowed(root: FileSystemDirectoryHandle, ask: boolean): Promise<boolean> {
    const dir = root as DirHandle;
    const p: Permission = { mode: "readwrite" };
    if (!dir.queryPermission || (await dir.queryPermission(p)) === "granted") return true;
    return ask && (await dir.requestPermission!(p)) === "granted";
  }

  private async dirHandle(path: string, create = false): Promise<DirHandle> {
    let dir = this.root;
    for (const part of path.split("/").filter(Boolean)) dir = await dir.getDirectoryHandle(part, { create });
    return dir as DirHandle;
  }

  private async fileHandle(path: string, create = false): Promise<FileSystemFileHandle> {
    return (await this.dirHandle(parentOf(path), create)).getFileHandle(nameOf(path), { create });
  }

  /** A folder's contents: folders first, without hidden files and node_modules. */
  async list(dir = ""): Promise<FolderEntry[]> {
    const entries: FolderEntry[] = [];
    for await (const [name, handle] of (await this.dirHandle(dir)).entries()) {
      // .crswap: Chrome's temporary file while it writes.
      if (name.startsWith(".") || name === "node_modules" || name.endsWith(".crswap")) continue;
      entries.push({ name, path: join(dir, name), directory: handle.kind === "directory" });
    }
    return entries.sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name));
  }

  private async readText(path: string): Promise<{ text: string; stamp: number }> {
    const file = await (await this.fileHandle(path)).getFile();
    if (file.size > MAX_TEXT_BYTES) throw new Error(`${path} is too large to edit (${Math.round(file.size / 1024)} KB)`);
    const text = await file.text();
    if (text.includes("\0")) throw new Error(`${path} isn't a text file`);
    return { text, stamp: file.lastModified };
  }

  /** Open a file. One without unsaved edits is read again if it changed on disk. */
  async open(path: string): Promise<OpenFile> {
    const known = this.files.get(path);
    if (known && isDirty(known)) return known;
    const { text, stamp } = await this.readText(path);
    if (known) {
      if (stamp !== known.stamp) {
        known.model.setValue(text);
        known.stamp = stamp;
        this.markSaved(known);
      }
      return known;
    }
    const uri = monaco.Uri.file(`folder/${this.name}/${path}`);
    monaco.editor.getModel(uri)?.dispose();
    const model = monaco.editor.createModel(text, languageOf(path), uri);
    const f: OpenFile = { path, model, savedVersion: model.getAlternativeVersionId(), stamp };
    model.onDidChangeContent(() => this.checkDirty(f));
    this.files.set(path, f);
    return f;
  }

  private checkDirty(f: OpenFile): void {
    const now = isDirty(f);
    if (now === this.dirty.has(f)) return;
    if (now) this.dirty.add(f);
    else this.dirty.delete(f);
    this.dirtyChanged();
  }

  private markSaved(f: OpenFile, version = f.model.getAlternativeVersionId()): void {
    f.savedVersion = version;
    this.checkDirty(f);
  }

  /**
   * Write a file. If another program changed it since it was read, `overwrite` decides; returns false
   * when it says no.
   */
  async save(f: OpenFile, overwrite: (path: string) => boolean): Promise<boolean> {
    const handle = await this.fileHandle(f.path, true);
    const disk = await handle.getFile();
    if (disk.lastModified !== f.stamp && disk.size > 0 && !overwrite(f.path)) return false;
    const version = f.model.getAlternativeVersionId(); // typing may go on while it's written
    const writable = await handle.createWritable();
    await writable.write(f.model.getValue());
    await writable.close();
    f.stamp = (await handle.getFile()).lastModified;
    this.markSaved(f, version);
    return true;
  }

  async meta(dir: string): Promise<ProjectMeta> {
    try {
      return JSON.parse((await this.readText(join(dir, META))).text) as ProjectMeta;
    } catch {
      return {};
    }
  }

  /**
   * The sources built when `path` is open: those of its project folder (and its src/), the main one
   * first. Arduino allows one sketch per folder, so other sketches (and, for C, other files with a
   * main()) are left out.
   */
  async projectSources(path: string): Promise<string[]> {
    const dir = projectDirOf(path);
    const found: string[] = [];
    const walk = async (d: string, deep: boolean) => {
      for (const e of await this.list(d)) {
        if (e.directory) {
          if (deep || (d === dir && e.name === "src")) await walk(e.path, true);
        } else if (isSource(e.name)) found.push(e.path);
      }
    };
    await walk(dir, false);

    const top = found.filter((p) => parentOf(p) === dir);
    const sketches = top.filter((p) => p.endsWith(".ino"));
    const hasMain = async (p: string) =>
      /\.(c|cc|cpp|cxx)$/i.test(p) && /\b(main|app_main)\s*\(/.test(this.files.get(p)?.model.getValue() ?? (await this.readText(p)).text);
    const mains: string[] = [];
    if (!sketches.length) for (const p of top) if (await hasMain(p)) mains.push(p);

    const folderName = dir ? nameOf(dir) : this.name;
    const wanted = (await this.meta(dir)).main;
    const candidates = sketches.length ? sketches : mains;
    const main = candidates.includes(path) ? path
      : candidates.find((p) => nameOf(p) === wanted)
        ?? candidates.find((p) => nameOf(p) === `${folderName}.ino`)
        ?? candidates[0]
        ?? (isSource(path) ? path : top[0]);
    if (!main) return [];
    return [main, ...found.filter((p) => p !== main && !candidates.includes(p))];
  }

  /**
   * Put an example in a folder of its own and return its main file. Nothing is overwritten: an
   * unchanged copy is reused, otherwise the new one gets a number.
   */
  async addExample(title: string, files: { path: string; content: string }[], meta: ProjectMeta): Promise<string> {
    const base = title.replace(/[^\w.-]+/g, "_").replace(/^[_.]+|_+$/g, "") || "example";
    const taken = new Set((await this.list()).map((e) => e.name.toLowerCase()));
    for (let n = 1; ; n++) {
      const dir = n === 1 ? base : `${base}_${n}`;
      // Arduino's convention: the sketch is named after its folder.
      const names = files.map((f, i) => (i === 0 && f.path.endsWith(".ino") ? `${dir}.ino` : f.path));
      if (taken.has(dir.toLowerCase())) {
        const same = await Promise.all(files.map((f, i) =>
          this.readText(join(dir, names[i])).then((d) => d.text === f.content, () => false)));
        if (same.every(Boolean)) return join(dir, names[0]);
        continue;
      }
      const write = async (name: string, content: string) => {
        const writable = await (await this.fileHandle(join(dir, name), true)).createWritable();
        await writable.write(content);
        await writable.close();
      };
      for (let i = 0; i < files.length; i++) await write(names[i], files[i].content);
      await write(META, `${JSON.stringify({ ...meta, main: names[0] }, null, 2)}\n`);
      return join(dir, names[0]);
    }
  }

  dispose(): void {
    for (const f of this.files.values()) f.model.dispose();
    this.files.clear();
    this.dirty.clear();
  }
}
