import {
	App,
	MarkdownView,
	Plugin,
	PluginSettingTab,
	Setting,
	TFile,
} from "obsidian";
import { syntaxTree } from "@codemirror/language";
import { RangeSetBuilder } from "@codemirror/state";
import {
	Decoration,
	DecorationSet,
	EditorView,
	PluginValue,
	ViewPlugin,
	ViewUpdate,
	WidgetType,
} from "@codemirror/view";
import {
	editorLivePreviewField,
	livePreviewState,
	requireApiVersion,
} from "obsidian";

const BASETAG = "basename-tag";

/** Name of the current vault, set in onload. */
let vaultName = "";

/** Create a custom tag node from text content (can include #). */
const createTagNode = (text: string | null, readingMode: boolean) => {
	const node = document.createElement("a");
	if (!text) return node;

	// Keep the 'tag' class for consistent css styles.
	node.className = `tag ${BASETAG}`;
	node.target = "_blank";
	node.rel = "noopener";
	// To comply with colorful-tag css seletor
	node.href = readingMode ? `${text}` : `#${text}`;

	const vaultStr = encodeURIComponent(vaultName);
	const queryStr = `tag:${encodeURIComponent(text)}`;
	node.dataset.uri = `obsidian://search?vault=${vaultStr}&query=${queryStr}`;

	// Remove the hash tags to conform to the same style.
	node.textContent = text.slice(text.lastIndexOf("/") + 1).replaceAll("#", "");

	node.onclick = (event) => {
		// Keep Obsidian's own tag handler from searching the shortened text.
		event.preventDefault();
		event.stopPropagation();
		window.open(node.dataset.uri);
	};

	return node;
};

/** Create a tag node in the type of widget from text content. */
class TagWidget extends WidgetType {
	constructor(private text: string, private readingMode: boolean) {
		super();
	}

	toDOM(view: EditorView): HTMLElement {
		return createTagNode(this.text, this.readingMode);
	}
}

class editorPlugin implements PluginValue {
	decorations: DecorationSet;

	constructor(view: EditorView) {
		this.decorations = this.buildDecorations(view);
	}

	update(update: ViewUpdate): void {
		if (
			update.view.composing ||
			// livePreviewState exists from Obsidian 0.15.3 on.
			(requireApiVersion("0.15.3") &&
				update.view.plugin(livePreviewState)?.mousedown)
		) {
			this.decorations = this.decorations.map(update.changes);
		} else if (
			update.docChanged ||
			update.selectionSet ||
			update.viewportChanged
		) {
			this.decorations = this.buildDecorations(update.view);
		}
	}

	private buildDecorations(view: EditorView): DecorationSet {
		const builder = new RangeSetBuilder<Decoration>();
		// Source mode shows the raw text.
		if (!view.state.field(editorLivePreviewField, false))
			return builder.finish();

		for (const { from, to } of view.visibleRanges) {
			syntaxTree(view.state).iterate({
				from,
				to,
				enter: (node) => {
					// Handle tags in the text region.
					if (node.name.includes("hashtag-end")) {
						// Step backwards to find the start of the tag.
						let { from } = node;
						while (from > 0 && view.state.sliceDoc(from - 1, from) !== "#")
							from--;

						// Do not render if falls under selection (cursor) range.
						const extendedFrom = from - 1;
						const extendedTo = node.to + 1;

						for (const range of view.state.selection.ranges) {
							if (extendedFrom <= range.to && range.from < extendedTo) {
								return;
							}
						}

						const text = view.state.sliceDoc(from, node.to);

						builder.add(
							// To include the "#".
							from - 1,
							node.to,
							Decoration.replace({
								widget: new TagWidget(text, false),
							}),
						);
					}

					// Handle tags in frontmatter.
					if (node.name === "hmd-frontmatter") {
						// Do not render if falls under selection (cursor) range.
						const extendedFrom = node.from;
						const extendedTo = node.to + 1;

						for (const range of view.state.selection.ranges) {
							if (extendedFrom <= range.to && range.from < extendedTo) {
								return;
							}
						}

						let frontmatterName = "";
						let currentNode = node.node;

						// Go up the nodes to find the name for frontmatter, max 20.
						for (let i = 0; i < 20; i++) {
							currentNode = currentNode.prevSibling ?? node.node;
							if (currentNode?.name.includes("atom")) {
								frontmatterName = view.state.sliceDoc(
									currentNode.from,
									currentNode.to,
								);
								break;
							}
						}

						// Ignore if it's not frontmatter for tags.
						if (
							frontmatterName.toLowerCase() !== "tags" &&
							frontmatterName.toLowerCase() !== "tag"
						)
							return;

						const contentNode = node.node;
						const content = view.state.sliceDoc(
							contentNode.from,
							contentNode.to,
						);
						const tagsArray = content.split(" ").filter((tag) => tag !== "");

						// Loop through the array of tags.
						let currentIndex = contentNode.from;
						for (let i = 0; i < tagsArray.length; i++) {
							builder.add(
								currentIndex,
								currentIndex + tagsArray[i].length,
								Decoration.replace({
									widget: new TagWidget(tagsArray[i], false),
								}),
							);

							// Length and the space char.
							currentIndex += tagsArray[i].length + 1;
						}
					}
				},
			});
		}

		return builder.finish();
	}
}

// Rerender Property by changing the text directly
const rerenderProperty = (root: ParentNode = document) => {
	root
		.querySelectorAll(
			`[data-property-key="tags"] .multi-select-pill-content span:not(.${BASETAG})`,
		)
		.forEach((node: HTMLSpanElement) => {
			const text = node.textContent ?? "";
			node.textContent = text.slice(text.lastIndexOf("/") + 1);
			node.classList.add(BASETAG);
			node.dataset.tag = text;
		});
}

/** Rerender the Properties of one file: its open notes and the side panel. */
const rerenderFileProperty = (app: App, file: TFile) => {
	const { workspace } = app;
	const leaves = workspace
		.getLeavesOfType("markdown")
		.filter((leaf) => (leaf.view as MarkdownView).file === file);
	// The Properties side panel shows the active file.
	if (workspace.getActiveFile() === file)
		leaves.push(...workspace.getLeavesOfType("file-properties"));
	leaves.forEach((leaf) => rerenderProperty(leaf.view.containerEl));
};

/** Root of every Bases view, in a .base file or embedded (Obsidian 1.9+). */
const BASES_ROOT = ".bases-view";
/** Tag links (`file.tags`, rendered values) and tag pills (editable `tags` cells). */
const BASES_TAGS =
	'a.tag, [data-property-type="tags"] .multi-select-pill-content > span';

/** What a shortened Bases tag showed before, to restore it. */
interface BasesOriginal {
	full: string;
	short: string;
	title: string | null;
}

/** An element the user is typing in, or that sits in one. */
const isEditing = (el: HTMLElement) =>
	el.isContentEditable ||
	el.closest("input, textarea, select, .multi-select-input") !== null;

/**
 * Shortens the visible text of tags in Bases views (display only).
 * Bases re-renders on scroll and on every data update, so a MutationObserver per window
 * picks up new tags; it only acts on nodes inside a Bases view, once per animation frame.
 */
class BasesTags {
	private windows = new Map<Window, () => void>();
	private originals = new WeakMap<HTMLElement, BasesOriginal>();

	/** Start watching a window; shortens the tags already shown. */
	observe(win: Window) {
		if (this.windows.has(win)) return;
		let queued = new Set<Element>();
		let frame = 0;
		const flush = () => {
			frame = 0;
			const roots = queued;
			queued = new Set();
			roots.forEach((root) => root.isConnected && this.shorten(root));
		};
		const observer = new MutationObserver((records) => {
			for (const { target, addedNodes } of records) {
				const inBases = (target as Element).closest?.(BASES_ROOT) != null;
				addedNodes.forEach((node) => {
					if (node.nodeType === Node.ELEMENT_NODE) {
						const el = node as Element;
						if (
							inBases ||
							el.matches(BASES_ROOT) ||
							el.querySelector(BASES_ROOT)
						)
							queued.add(el);
					} else if (inBases) {
						// New text in an existing element, such as a reused tag.
						queued.add(target as Element);
					}
				});
			}
			if (queued.size > 0 && !frame) frame = win.requestAnimationFrame(flush);
		});
		observer.observe(win.document.body, { childList: true, subtree: true });
		this.windows.set(win, () => {
			observer.disconnect();
			if (frame) win.cancelAnimationFrame(frame);
		});
		this.shorten(win.document.body);
	}

	/** Stop watching a window, restoring its full names unless it is closing. */
	disconnect(win: Window, restore = true) {
		this.windows.get(win)?.();
		this.windows.delete(win);
		if (restore) this.restore(win.document);
	}

	/** Stop watching every window and restore full names. */
	disconnectAll() {
		[...this.windows.keys()].forEach((win) => this.disconnect(win));
	}

	private shorten(root: Element) {
		const els = Array.from(root.querySelectorAll<HTMLElement>(BASES_TAGS));
		if (root.matches(BASES_TAGS)) els.push(root as HTMLElement);
		for (const el of els) {
			if (
				el.childElementCount > 0 ||
				!el.closest(BASES_ROOT) ||
				isEditing(el)
			)
				continue;
			const text = el.textContent ?? "";
			// Already done, unless Bases has since reused the element for another tag.
			const done = this.originals.get(el);
			if (done?.short === text) continue;
			const short = text.slice(text.lastIndexOf("/") + 1).replaceAll("#", "");
			if (short === text || !short) continue;
			this.originals.set(el, {
				full: text,
				short,
				title: done ? done.title : el.getAttribute("title"),
			});
			el.setAttribute("title", text);
			el.classList.add(BASETAG);
			el.textContent = short;
		}
	}

	private restore(doc: Document) {
		doc
			.querySelectorAll<HTMLElement>(`${BASES_ROOT} .${BASETAG}`)
			.forEach((el) => {
				const original = this.originals.get(el);
				if (!original) return;
				this.originals.delete(el);
				el.classList.remove(BASETAG);
				if (original.title === null) el.removeAttribute("title");
				else el.setAttribute("title", original.title);
				if (el.textContent === original.short)
					el.textContent = original.full;
			});
	}
}

export default class TagRenderer extends Plugin {
	public settings: SettingParams = DEFAULT_SETTING;
	private basesTags = new BasesTags();

	async onload() {
		vaultName = this.app.vault.getName();
		await this.loadSettings();
		this.registerEditorExtension(
			ViewPlugin.fromClass(editorPlugin, {
				decorations: (value) =>
					// only renders on editor if setting allows
					this.settings.renderOnEditor
						? value.decorations
						: new RangeSetBuilder<Decoration>().finish(),
			}),
		);

		this.registerMarkdownPostProcessor((el: HTMLElement) => {
			// Find the original tags to render.
			el.querySelectorAll(`a.tag:not(.${BASETAG})`).forEach(
				(node: HTMLAnchorElement) => {
					// Remove class 'tag' so it doesn't get rendered again.
					node.removeAttribute("class");
					// Hide this node and append the custom tag node in its place.
					node.hide();
					node.parentNode?.insertBefore(
						createTagNode(node.textContent, true),
						node,
					);
				},
			);
		});

		// Rerender property by changing the text directly
		this.registerEvent(
			this.app.workspace.on("layout-change", () => rerenderProperty())
		);

		this.registerEvent(
			this.app.workspace.on("file-open", () => rerenderProperty())
		);

		// The tags widget rebuilds its pills with full names on every edit.
		this.registerEvent(
			this.app.metadataCache.on("changed", (file) =>
				// Let the panel finish its own re-render first.
				window.setTimeout(() => rerenderFileProperty(this.app, file), 0),
			),
		);

		// Opt-in: shorten tags in Bases views.
		this.app.workspace.onLayoutReady(() => this.updateBasesTags());
		this.registerEvent(
			this.app.workspace.on("window-open", (_, win) => {
				if (this.settings.renderOnBases) this.basesTags.observe(win);
			}),
		);
		this.registerEvent(
			this.app.workspace.on("window-close", (_, win) =>
				this.basesTags.disconnect(win, false),
			),
		);
		this.register(() => this.basesTags.disconnectAll());

		this.addSettingTab(new SettingTab(this.app, this));
	}

	/** Watch every open window for Bases tags, or stop and restore full names. */
	updateBasesTags() {
		if (!this.settings.renderOnBases) {
			this.basesTags.disconnectAll();
			return;
		}
		const wins = new Set<Window>([window]);
		this.app.workspace.iterateAllLeaves((leaf) =>
			wins.add(leaf.view.containerEl.win),
		);
		wins.forEach((win) => this.basesTags.observe(win));
	}

	async loadSettings() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTING,
			(await this.loadData()) as Partial<SettingParams>,
		);
	}
	async saveSettings() {
		await this.saveData(this.settings);
	}
}

interface SettingParams {
	renderOnEditor: boolean;
	renderOnBases: boolean;
}

const DEFAULT_SETTING: SettingParams = {
	renderOnEditor: true,
	renderOnBases: false,
};

class SettingTab extends PluginSettingTab {
	constructor(public app: App, public plugin: TagRenderer) {
		super(app, plugin);
	}

	display() {
		const { settings: setting } = this.plugin;
		const { containerEl } = this;
		containerEl.empty();

		const editorSetting = new Setting(containerEl);
		editorSetting
			.setName("Render on Editor")
			.setDesc("Render basetags also on editor.")
			.addToggle((toggle) => {
				toggle.setValue(setting.renderOnEditor);
				toggle.onChange(async (value) => {
					setting.renderOnEditor = value;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("Base names in Bases views (experimental)")
			.setDesc(
				"Show basetags in Bases tables and cards. Display only; relies on Obsidian's internal markup, so it may stop working after an update.",
			)
			.addToggle((toggle) => {
				toggle.setValue(setting.renderOnBases);
				toggle.onChange(async (value) => {
					setting.renderOnBases = value;
					await this.plugin.saveSettings();
					this.plugin.updateBasesTags();
				});
			});
	}
}
