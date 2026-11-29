// Gera o PDF da apresentação com o Chrome instalado: um slide por página, em 1920×1080, já com as animações
// terminadas. Uso: node scripts/export-pdf.mjs [saída.pdf]
//
// Por que não usar o export-pdf.sh do frontend-slides? Ele baixa o Playwright e um Chromium (~150 MB) e fotografa
// logo depois de trocar de slide, quando as animações do Remotion ainda estão no começo.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = join(root, 'dist', 'index.html');
const out = resolve(process.argv[2] ?? join(root, 'dist', 'Casa-apresentacao.pdf'));

if (!existsSync(html)) {
  console.error('Rode "npm run build" antes: dist/index.html não existe.');
  process.exit(1);
}

const CHROME = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p));
if (!CHROME) {
  console.error('Chrome ou Edge não encontrado. Informe o caminho em CHROME_PATH.');
  process.exit(1);
}

const { default: puppeteer } = await import('puppeteer-core');

const tmp = mkdtempSync(join(tmpdir(), 'casa-pdf-'));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080 });
  await page.goto(pathToFileURL(html).href, { waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);

  // Tempo para a animação de cada slide chegar ao quadro final (a 30 quadros por segundo).
  const settle = [4500, 8500, 3500, 9000, 9500, 3500, 8500, 8000, 3500, 10500, 3500, 3500, 3500, 5500, 3500];
  const total = await page.$$eval('.slide', (s) => s.length);
  const shots = [];
  for (let i = 0; i < total; i++) {
    if (i > 0) await page.keyboard.press('ArrowRight');
    await new Promise((r) => setTimeout(r, settle[i] ?? 4000));
    const file = join(tmp, `s${String(i + 1).padStart(2, '0')}.png`);
    await page.screenshot({ path: file });
    shots.push(file);
    process.stdout.write(`  slide ${i + 1}/${total}\r`);
  }
  console.log('');

  // Monta o PDF: uma página 1920×1080 por captura.
  const doc = await browser.newPage();
  const imgs = shots.map((f) => `<img src="data:image/png;base64,${readFileSync(f).toString('base64')}">`).join('');
  await doc.setContent(
    `<!doctype html><style>@page{size:1920px 1080px;margin:0}html,body{margin:0;background:#000}img{display:block;width:1920px;height:1080px;break-after:page}</style>${imgs}`,
    { waitUntil: 'load' },
  );
  mkdirSync(dirname(out), { recursive: true });
  await doc.pdf({ path: out, width: '1920px', height: '1080px', printBackground: true, preferCSSPageSize: true });
  console.log(`PDF salvo em ${out}`);
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
