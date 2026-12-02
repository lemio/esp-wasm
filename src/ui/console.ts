export type LogLevel = "info" | "error" | "ok" | "muted" | "warn";

// Keep the panel responsive when a chip prints continuously (a loop() printing over USB sends megabytes a
// minute): text is queued and added to the page in batches, and only the newest is kept.
const MAX_NODES = 2000;
const MAX_CHARS = 200_000;
/** How often queued text is added to the page. A timer, not requestAnimationFrame: that stops in hidden tabs. */
const FLUSH_MS = 50;

// ESP-IDF log colours: E (red), W (yellow), I (green), D/V (no colour).
const ANSI_CLASS: Record<string, LogLevel | undefined> = { "31": "error", "33": "warn", "32": "ok" };

/** Append-only output panel. Also usable as an esptool-js terminal. */
export class Console {
  /** Colour carried over between serial chunks: an escape code can arrive in one chunk and its text in the next. */
  private serialClass: LogLevel | undefined;
  private pendingEscape = "";

  /** Text not on the page yet: runs of one colour. */
  private queue: { text: string; level: LogLevel | undefined }[] = [];
  private queued = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Characters in the text nodes on the page. */
  private shown = 0;

  constructor(private readonly el: HTMLElement) {}

  log(text: string, level: LogLevel = "info"): void {
    this.append(text.endsWith("\n") ? text : text + "\n", level);
  }

  write(text: string): void {
    this.append(text, "info");
  }

  /** Raw device output: strips \r and turns ANSI colour codes into styling. */
  serial(chunk: string): void {
    const text = (this.pendingEscape + chunk).replace(/\r/g, "");
    this.pendingEscape = "";
    let last = 0;
    for (const m of text.matchAll(/\x1b\[([0-9;]*)m/g)) {
      if (m.index > last) this.append(text.slice(last, m.index), this.serialClass);
      const codes = m[1].split(";");
      this.serialClass = codes.includes("0") && codes.length === 1 ? undefined
        : codes.map((c) => ANSI_CLASS[c]).find(Boolean) ?? this.serialClass;
      last = m.index + m[0].length;
    }
    let rest = text.slice(last);
    // Hold back a partial escape sequence at the end of the chunk.
    const partial = rest.match(/\x1b(\[[0-9;]*)?$/);
    if (partial) {
      this.pendingEscape = partial[0];
      rest = rest.slice(0, partial.index);
    }
    if (rest) this.append(rest, this.serialClass);
  }

  /** Add an element (e.g. a suggestion with buttons) to the output. */
  appendElement(node: HTMLElement): void {
    this.flush(); // after the text that came before it
    this.el.append(node);
    this.el.scrollTop = this.el.scrollHeight;
  }

  clear(): void {
    this.queue = [];
    this.queued = this.shown = 0;
    this.el.replaceChildren();
  }

  /** Adapter for esptool-js' IEspLoaderTerminal. */
  asTerminal() {
    return {
      clean: () => this.clear(),
      writeLine: (data: string) => this.log(data, "muted"),
      write: (data: string) => this.write(data),
    };
  }

  private append(text: string, level: LogLevel | undefined): void {
    if (level === "info") level = undefined;
    const last = this.queue[this.queue.length - 1];
    if (last && last.level === level && last.text.length < 4096) last.text += text;
    else this.queue.push({ text, level });
    this.queued += text.length;
    // More arrived than the panel keeps: the oldest would be removed right after being added.
    while (this.queue.length > 1 && (this.queued - this.queue[0].text.length >= MAX_CHARS || this.queue.length > MAX_NODES)) {
      this.queued -= this.queue.shift()!.text.length;
    }
    this.timer ??= setTimeout(() => this.flush(), FLUSH_MS);
  }

  /** Add the queued text to the page. */
  private flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.queue.length) return;
    const atBottom = this.el.scrollHeight - this.el.scrollTop - this.el.clientHeight < 40;
    const nodes = document.createDocumentFragment();
    for (const { text, level } of this.queue) {
      const kept = text.slice(-MAX_CHARS);
      this.shown += kept.length;
      if (level) {
        const span = document.createElement("span");
        span.className = level;
        span.textContent = kept;
        nodes.append(span);
      } else {
        nodes.append(document.createTextNode(kept));
      }
    }
    this.queue = [];
    this.queued = 0;
    this.el.append(nodes);
    while (this.el.childNodes.length > 1 && (this.el.childNodes.length > MAX_NODES || this.shown > MAX_CHARS)) {
      const first = this.el.firstChild!;
      // Added elements (appendElement) weren't counted.
      if (!(first instanceof HTMLElement) || first.tagName === "SPAN") this.shown -= first.textContent!.length;
      first.remove();
    }
    // Only follow the output if the user hasn't scrolled up to read something.
    if (atBottom) this.el.scrollTop = this.el.scrollHeight;
  }
}
