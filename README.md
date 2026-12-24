# Obsidian Base Tag Renderer

This plugin renders only the basename for tags while maintaining the nested strucutres elsewhere.

It also appends a new class name (`basename-tag`) so it's possible to add custom style to it.

Tags in Bases views show their full names by default. The setting **Base names in Bases views (experimental)**,
off by default, shortens them in Bases tables and cards too, with the full tag in a tooltip. It only changes what is
displayed, never the note, but Obsidian has no API for this: it relies on Bases' internal markup and may stop working
after an Obsidian update.

> [!NOTE]
> **Maintenance mode.** I no longer use Obsidian: my notes have moved to a custom database system of my own, so this
> plugin is not actively developed. It is not archived either. It is kept working with the latest Obsidian release
> through AI-agent-assisted updates: bug fixes and API compatibility only. **No feature requests will be taken.** If
> you need a feature, please fork the repo; the code is a single small file.

![](pic/basetag.gif)

The custom css applied for the above example -

```css
a.basename-tag[href*="animal"]::before,
span.basename-tag[data-tag*="animal"]::before {
    content: "😍 ";
}
a.basename-tag[href*="cat"]::before,
span.basename-tag[data-tag*="cat"]::before {
    content: "🐱 ";
}
a.basename-tag[href*="dog"]::before,
span.basename-tag[data-tag*="dog"]::before {
    content: "🐶 ";
}
```

# Version 1.3 (December 20th, 2026)

- Work with the current Obsidian release.
- Render tags that include underscores in editing mode.
- Search the full tag, not the basename, when a tag is clicked.
- Keep editor decorations on the right tags after edits.
- Leave tags raw in source mode.
- Keep Obsidian's own classes on tag pills in properties.

# Version 1.2 (July 30th, 2023)

- Add text change for tags in property as well.

# Version 1.1 (Feb 23rd, 2023)

- Add support for editor mode including tags in the frontmatter.

