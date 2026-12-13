# Inkfolk

Generate SVG avatars offline in a browser or Node.js with no runtime dependencies.

```js
import { createAvatar, styles } from "@oddfolk/avatars";
const svg = createAvatar({style:"folk",seed:"Nora",traits:{hair:"waves"}});
```

Inspect `styles` for allowed options. Use a stable seed per user.
MIT licensed. Keep LICENSE with redistributions.
