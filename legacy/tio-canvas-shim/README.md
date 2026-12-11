# @tio-canvas/canvas (renamed)

This package is now **@tiodihan/desos**, and its command is `desos`. This version only points at the new package, so a project
that still uses the old name keeps working: `npm update` installs `@tiodihan/desos`, and the `tio-canvas` command runs `desos`.

Switch when you like: `npm uninstall @tio-canvas/canvas && npm install -D @tiodihan/desos`, then change `@tio-canvas/canvas` to
`@tiodihan/desos` in your dev server file.
