// Renders v2/preview.jpg, the picture shown when the site is linked on X and
// elsewhere: the title screen without its buttons. Run it again if the title
// screen changes (and bump the ?v= on og:image so sites fetch the new one).
//
//   npm run pages:dev            (one terminal)
//   npm run preview-image [url]  (another)
import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:8788/';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, bypassCSP: true });
await page.goto(url);
await page.waitForSelector('#menuPlayBtn', { state: 'visible' });
await page.addStyleTag({ content: '#game-root button, [id*="version" i] { visibility: hidden !important; }' });
await page.waitForTimeout(2500);
await page.screenshot({ path: 'v2/preview.jpg', type: 'jpeg', quality: 90 });
await browser.close();
