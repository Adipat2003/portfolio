// Copies the machine-readable artifacts into the static export so the URLs stay
// identical to the current live site (/portfolio/api/portfolio.json, llms.txt,
// robots.txt) after the Pages source switches to the Next build.
import { cpSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(root, "out");
const requiredLandmarkArt = join(root, "art", "marina-city-east.svg");

if (!existsSync(out)) {
  console.error("postbuild: out/ missing; did next build fail?");
  process.exit(1);
}

if (!existsSync(requiredLandmarkArt)) {
  console.error("postbuild: required landmark art missing: art/marina-city-east.svg");
  process.exit(1);
}

// The authored landmark SVGs are published for the walkthrough panel.
for (const item of ["api", "art", "llms.txt", "robots.txt"]) {
  const from = join(root, item);
  if (existsSync(from)) {
    cpSync(from, join(out, item), { recursive: true });
    console.log(`postbuild: copied ${item}`);
  } else {
    console.warn(`postbuild: ${item} not found, skipped`);
  }
}

if (!existsSync(join(out, "art", "marina-city-east.svg"))) {
  console.error("postbuild: required GitHub Pages asset missing: /portfolio/art/marina-city-east.svg");
  process.exit(1);
}
