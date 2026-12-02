/**
 * Installed libraries in a build (both chip families): their files in the compiler's filesystem,
 * their include paths, and their objects. Each object is compiled once: cached in memory and in the
 * browser database, keyed by library version, a hash of toolchain and flags, and file.
 */
import { OBJECTS, dbRequest, gunzipBlob, gzip } from "../libraries/db";
import { BuildError, parseDiagnostics } from "./diagnostics";
import type { Toolchain } from "./toolchain";
import type { BuildLibrary, Diagnostic, LogLevel, SourceFile } from "./types";
import { runWasi } from "./wasi-runner";

/** Compiled library objects, kept for the worker's lifetime: key → object file. */
const libraryObjects = new Map<string, Uint8Array>();

/** FNV-1a, to keep object cache keys short. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16);
}

/** Compiled objects persist in the browser database (gzip), so a library compiles once, not per session. */
async function cachedObject(key: string): Promise<Uint8Array | undefined> {
  try {
    const blob = await dbRequest(OBJECTS, "readonly", (s) => s.get(key) as IDBRequest<Blob | undefined>);
    return blob ? await gunzipBlob(blob) : undefined;
  } catch {
    return undefined; // no IndexedDB (e.g. private mode): compile instead
  }
}
async function storeObject(key: string, data: Uint8Array): Promise<void> {
  try {
    const blob = await gzip(data);
    await dbRequest(OBJECTS, "readwrite", (s) => s.put(blob, key));
  } catch { /* best effort */ }
}

const libRoot = (lib: BuildLibrary) => `/libs/${lib.id.replace(/[^A-Za-z0-9_.-]/g, "_")}`;
const LIB_SOURCE = /\.(c|cc|cpp|cxx|S)$/;

/** Put the libraries' files in the filesystem (`rewrite` adapts them to the compiler); returns their include flags. */
export function addLibraries(tc: Toolchain, libraries: BuildLibrary[], rewrite: (f: SourceFile) => string = (f) => f.content): string[] {
  tc.vfs.resetDir("libs");
  for (const lib of libraries) {
    for (const f of lib.files) tc.vfs.writeFile(`${libRoot(lib).slice(1)}/${f.path}`, rewrite(f));
  }
  // -isystem: warnings inside third-party headers don't flood the sketch's output.
  return libraries.flatMap((lib) => lib.includeDirs.flatMap((d) => ["-isystem", `${libRoot(lib)}${d === "." ? "" : `/${d}`}`]));
}

/** Compile the libraries' sources and append their objects. `args(isC)` are the compiler's flags. */
export async function compileLibraries(
  tc: Toolchain,
  libraries: BuildLibrary[],
  { cacheKey, args, objects, diagnostics, log }: {
    /** Everything besides toolchain and file that changes the objects. */
    cacheKey: string[];
    args: (isC: boolean) => string[];
    objects: string[];
    diagnostics: Diagnostic[];
    log: (text: string, level?: LogLevel) => void;
  },
): Promise<void> {
  const { vfs } = tc;
  const flagsHash = hash([tc.manifest.version, ...cacheKey].join(" "));
  for (const lib of libraries) {
    const sources = lib.files.filter((x) => LIB_SOURCE.test(x.path));
    let compiled = 0;
    for (const f of sources) {
      const key = `${lib.id}@${lib.version}|${flagsHash}|${f.path}`;
      const obj = `/build/lib${objects.length}.o`;
      let data = libraryObjects.get(key) ?? (await cachedObject(key));
      if (!data) {
        if (compiled === 0) log(`Compiling library ${lib.id} (${sources.length} files, once; then it's cached)…`, "muted");
        compiled++;
        if (compiled % 50 === 0) log(`  ${compiled}/${sources.length}`, "muted");
        const res = await runWasi(tc.clang, [
          tc.manifest.tools.clang.argv0,
          ...args(f.path.endsWith(".c")),
          "-w", // third-party code: don't flood the output with its warnings
          "-fno-color-diagnostics",
          "-c", `${libRoot(lib)}/${f.path}`,
          "-o", obj,
        ], vfs);
        diagnostics.push(...parseDiagnostics(res.stderr));
        if (res.exitCode !== 0) {
          throw new BuildError(`Compiling library ${lib.id} (${f.path}) failed`, diagnostics, res.stderr);
        }
        data = vfs.readFile(obj)!.slice();
        await storeObject(key, data);
      } else {
        vfs.writeFile(obj.slice(1), data);
      }
      libraryObjects.set(key, data);
      objects.push(obj);
    }
  }
}
