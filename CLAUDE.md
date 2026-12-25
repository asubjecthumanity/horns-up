# Working on this app

A marching band drill-writing app for Mac and Windows: Electron, TypeScript, React, Canvas 2D for the chart, three.js for the stands view.

- `src/core/`: the engine. Pure TypeScript, no DOM, no Electron. Start with `types.ts` (the document and its units), then `ops.ts` (every edit), `motion.ts` (where everyone is at any count), `forms.ts`, `assign.ts`, `checks.ts`, `coords.ts`, `package.ts` (the saved file).
- `src/app/`: the window. `state/store.ts` holds the document, undo and view state. Edits only go through `apply` or the gesture functions, using functions from `ops.ts`.
- `src/main/`, `src/preload/`: Electron. The window reaches the desktop only through `window.desk` (`preload/api.ts`).
- `src/share/`: files made for other people: PDFs, the phone dot book, video.
- `src/core/brand.ts`: the only place the product name is written.
- `site/`: hornsup.freemanmiller.net. Its field is drawn with the app's own code; `npm run site` rebuilds it, and `site/public/` is what gets served.

Rules
- Distances are 8-to-5 steps, x from the 50 (side 2 positive), y from the front sideline. Time is counts. See the header of `types.ts`.
- The document is immutable. Never mutate a show; caches are keyed by object identity.
- Comments explain why, not what. No dead code, no "just in case" options.
- Interface words are for band directors and students: plain verbs, sentence case, no jargon from the code. Say what to do next when something fails. Buttons say what they do.
- Every colour comes from the tokens in `src/app/styles/tokens.css`. Section colours belong to people; orange means "now"; yellow means "a problem"; green means "press this".
- `npm run typecheck && npm test` must pass before a piece is finished.
