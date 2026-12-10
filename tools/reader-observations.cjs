const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');

// Call from the Playwright session that already opened the selected lesson.
// Each probe has { key, kind, selector, actions?, input?, frame? }.
// actions: [{selector, click:true} | {selector, fill:"value"} | {reload:true}].
// input: {selector, values:["1","2"]} for a model. selector points at its readout.
// For text fragments use a locator scoped to the actual question/answer, not body.
// Returns { key, actual } rows for one viewport. Keep failed rows for diagnosis.
async function observeReader(page, probes) {
  const rows = [];
  for (const probe of probes) {
    try {
      const scope = probe.frame ? page.frameLocator(probe.frame) : page;
      for (const action of probe.actions ?? []) {
        if (action.reload) await page.reload({ waitUntil: 'domcontentloaded' });
        else if (action.click) await scope.locator(action.selector).click();
        else if (action.press) await scope.locator(action.selector).press(action.press);
        else if (action.file) await scope.locator(action.selector).setInputFiles(action.file);
        else await scope.locator(action.selector).fill(action.fill);
      }
      const node = scope.locator(probe.selector);
      await node.waitFor({ state: 'visible', timeout: 3000 });
      let actual;
      if (probe.kind === 'image') {
        const src = await node.evaluate(async img => {
          await img.decode();
          return img.currentSrc;
        });
        let imageUrl = src;
        // Read the exact asset already selected by the browser. Cross-origin and
        // file: images can display normally while still tainting a canvas.
        if (src.startsWith('file:') || /^https?:/.test(src)) {
          let bytes;
          if (src.startsWith('file:')) bytes = fs.readFileSync(fileURLToPath(src));
          else {
            const response = await page.request.get(src);
            if (!response.ok()) throw new Error('Image fetch failed: ' + response.status());
            bytes = await response.body();
          }
          const extension = path.extname(new URL(src).pathname).toLowerCase();
          const mime = { '.svg': 'svg+xml', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp', '.gif': 'gif' };
          imageUrl = 'data:image/' + (mime[extension] ?? 'png') + ';base64,' + bytes.toString('base64');
        }
        actual = await node.evaluate(async (_element, url) => {
          const img = new Image();
          img.src = url;
          await img.decode();
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const context = canvas.getContext('2d');
          context.drawImage(img, 0, 0);
          const bytes = context.getImageData(0, 0, canvas.width, canvas.height).data;
          const digest = await crypto.subtle.digest('SHA-256', bytes);
          return [canvas.width, canvas.height, Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')].join(':');
        }, imageUrl);
      } else if (probe.kind === 'model') {
        actual = [];
        const peers = (probe.input.peers ?? []).map(selector => scope.locator(selector));
        const readPeers = () => Promise.all(peers.map(async peer => (await peer.innerText()).trim()));
        const original = await readPeers();
        for (const value of probe.input.values) {
          const control = scope.locator(probe.input.selector);
          if (probe.input.keys) await control.press(probe.input.keys[value]);
          else {
            await control.fill(value);
            await control.blur();
          }
          await node.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          if (JSON.stringify(await readPeers()) !== JSON.stringify(original)) {
            throw new Error('Changing one model changed another model');
          }
          actual.push({ input: value, output: (await node.innerText()).trim() });
        }
      } else {
        if (probe.kind.startsWith('saved-') && (!probe.actions?.some(action => action.reload) ||
          !(await scope.locator(probe.editor ?? probe.selector).isEditable()))) {
          throw new Error('Saved work requires a reload and an editable field');
        }
        actual = await node.evaluate(el => 'value' in el && /^(INPUT|TEXTAREA)$/.test(el.tagName) ? el.value : el.innerText);
        if (probe.fragment && actual.includes(probe.fragment)) actual = probe.fragment;
      }
      rows.push({ key: probe.key, actual });
    } catch (error) {
      rows.push({ key: probe.key, error: error.message });
    }
  }
  return rows;
}

async function main([entry, lesson, planPath]) {
  if (!entry || !lesson || !planPath) {
    throw new Error('Usage: node tools/reader-observations.cjs <entry.html> <lesson-id> <private-plan.json>');
  }
  const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  const folder = path.dirname(path.resolve(planPath));
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const observations = {};
  try {
    for (const [name, width] of [['desktop', 1280], ['narrow', 390]]) {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await context.newPage();
      await page.route(/^https?:/, route => route.request().resourceType() === 'image' &&
        route.request().url().startsWith('https:') ? route.continue() : route.abort());
      await page.goto(pathToFileURL(path.resolve(entry)).href, { waitUntil: 'domcontentloaded' });
      await page.evaluate(id => openLesson(library.get(id)), lesson);
      observations[name] = await observeReader(page, plan.probes);
      await page.screenshot({ path: path.join(folder, 'reader-' + name + '.png'), fullPage: true });
      await context.close();
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(observations, null, 2));
  if (Object.values(observations).flat().some(row => row.error)) process.exitCode = 1;
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { observeReader };
