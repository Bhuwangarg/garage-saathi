# Error states everywhere — UX/UI (11 Dec)

Owner: "deploy error states in this whole Garage Saathi. Like this should be an error which would have shown to him."
(Mohan ji's fuel Save stayed grey; the reason was a grey line under the button, below the screen's edge.)

1. **A disabled button says why when tapped, on every screen and sheet** (Kit.on, one place). The reason is its
   `data-why`, the hint line drawn after it, or the sheet's action-bar hint. It shows as a toast, the hint line turns
   red (`.k-hint-err`, `--red`) and scrolls into view, and the button shakes. With no reason drawn anywhere:
   "Something on this form is still missing. Check each field."
2. **An error nobody caught is said, not swallowed** (app.js): "Something went wrong. Try again. If it keeps
   happening, tell the office." At most once every 20 s; lost-connection errors are left to sync, which says them.
