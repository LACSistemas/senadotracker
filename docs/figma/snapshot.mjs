import { chromium } from 'playwright';
import fs from 'node:fs';

const url = process.argv[2];
const outPath = process.argv[3];
const viewportWidth = parseInt(process.argv[4] || '1440', 10);
const viewportHeight = parseInt(process.argv[5] || '900', 10);
const interaction = process.argv[6] || null;
if (!url || !outPath) {
  console.error('usage: node snapshot.mjs <url> <outPath> [width] [height] [interaction]');
  console.error('interaction: nav-legislativo | nav-judiciario | mobile-menu | search:<query> | loading');
  process.exit(1);
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: viewportWidth, height: viewportHeight } });

if (interaction === 'loading') {
  // Tenta flagrar o fallback do loading.tsx: navega sem esperar o streaming SSR terminar
  // (Suspense troca o fallback pelo conteúdo final na mesma resposta HTTP, então não dá pra
  // "esperar" por isso — é uma corrida; serializa assim que o documento é commitado).
  await page.goto(url, { waitUntil: 'commit', timeout: 60000 });
  await page.waitForTimeout(parseInt(process.argv[7] || '150', 10));
} else {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  try {
    await page.waitForLoadState('networkidle', { timeout: 15000 });
  } catch (e) {
    // dev server websockets can keep the network non-idle; proceed anyway
  }
  await page.waitForTimeout(1500);
}

// Força um estado de interação específico antes de serializar (dropdowns de nav, menu mobile,
// busca global) — necessário porque o dropdown desktop é CSS puro (group-hover/group-focus-within,
// que não sobrevive à serialização estática) e a busca é um <dialog> cujo conteúdo só existe após
// digitar e esperar o debounce.
if (interaction === 'nav-legislativo' || interaction === 'nav-judiciario') {
  const label = interaction === 'nav-legislativo' ? 'Legislativo' : 'Judiciário';
  await page.evaluate((label) => {
    const links = Array.from(document.querySelectorAll('nav[aria-label="Navegação principal"] > div.group > a'));
    const trigger = links.find((a) => a.textContent?.trim().startsWith(label));
    const panel = trigger?.parentElement?.querySelector('div.invisible, div[class*="invisible"]');
    if (panel) {
      panel.style.visibility = 'visible';
      panel.style.opacity = '1';
      panel.style.transform = 'none';
    }
  }, label);
} else if (interaction === 'mobile-menu') {
  await page.evaluate(() => {
    const details = Array.from(document.querySelectorAll('details')).find((d) => d.querySelector('summary')?.textContent?.trim() === 'Menu');
    if (details) details.setAttribute('open', '');
  });
} else if (interaction?.startsWith('search:')) {
  const query = interaction.slice('search:'.length);
  await page.click('button[aria-label^="Buscar"]');
  await page.waitForTimeout(300);
  await page.fill('dialog[open] input[aria-label^="Buscar"]', query);
  await page.waitForTimeout(1200);
}

if (interaction !== 'loading') {
  // Scroll through the whole page first: some sections only render their content
  // (charts, maps) once an IntersectionObserver sees them enter the viewport.
  await page.evaluate(async () => {
    const distance = 600;
    const delay = 120;
    let total = 0;
    while (total < document.body.scrollHeight) {
      window.scrollBy(0, distance);
      total += distance;
      await new Promise((r) => setTimeout(r, delay));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(800);
}

const html = await page.evaluate(async () => {
  async function toDataUri(absUrl) {
    try {
      const resp = await fetch(absUrl);
      if (!resp.ok) return null;
      const blob = await resp.blob();
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    } catch (e) {
      return null;
    }
  }

  let cssText = '';
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        cssText += rule.cssText + '\n';
      }
    } catch (e) {
      if (sheet.href) {
        try {
          const r = await fetch(sheet.href);
          cssText += (await r.text()) + '\n';
        } catch (e2) {}
      }
    }
  }

  const urlRegex = /url\((['"]?)([^'")]+)\1\)/g;
  const imageExtRegex = /\.(png|jpe?g|gif|svg|webp|avif)(\?|#|$)/i;
  const matches = [...cssText.matchAll(urlRegex)];
  const uniqueUrls = [...new Set(matches.map((m) => m[2]).filter((u) => !u.startsWith('data:') && imageExtRegex.test(u)))];
  for (const u of uniqueUrls) {
    const abs = new URL(u, document.baseURI).href;
    const dataUri = await toDataUri(abs);
    if (dataUri) {
      cssText = cssText.split(u).join(dataUri);
    }
  }

  const clone = document.documentElement.cloneNode(true);
  clone.querySelectorAll('script, noscript').forEach((n) => n.remove());

  const liveImgs = Array.from(document.querySelectorAll('img'));
  const cloneImgs = Array.from(clone.querySelectorAll('img'));
  for (let i = 0; i < liveImgs.length; i++) {
    const src = liveImgs[i].currentSrc || liveImgs[i].src;
    if (!src || src.startsWith('data:')) continue;
    const dataUri = await toDataUri(src);
    if (dataUri && cloneImgs[i]) {
      cloneImgs[i].setAttribute('src', dataUri);
      cloneImgs[i].removeAttribute('srcset');
    }
  }

  const head = clone.querySelector('head');
  const styleTag = document.createElement('style');
  styleTag.textContent = cssText;
  if (head) head.appendChild(styleTag);
  else clone.insertBefore(styleTag, clone.firstChild);

  return '<!DOCTYPE html>\n' + clone.outerHTML;
});

fs.writeFileSync(outPath, html, 'utf8');
console.log(JSON.stringify({ bytes: Buffer.byteLength(html, 'utf8'), outPath }));

await browser.close();
