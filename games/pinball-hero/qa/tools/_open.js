// 공용: 게임 html을 헤드리스 브라우저로 열어 테스트 훅을 쓸 수 있게 한다.
// 대상: --src <html 경로> 또는 환경변수 PH_SRC. 없으면 이 도구가 있는 게임의 src/index.html.
// 브라우저: 환경변수 CHROME_PATH가 있으면 그 크롬, 없으면 playwright 기본 chromium.
const path = require('path');
const { chromium } = require('playwright');
function srcPath() {
  const i = process.argv.indexOf('--src');
  const p = i > 0 ? process.argv[i+1] : process.env.PH_SRC;
  return path.resolve(p || path.join(__dirname, '..', '..', 'src', 'index.html'));
}
function args() { const a = process.argv.slice(2); const i = a.indexOf('--src'); if (i >= 0) a.splice(i, 2); return a; }
async function open() {
  const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + srcPath().replace(/\\/g, '/')); await p.waitForTimeout(400);
  await p.evaluate(() => { window.__pause = true; window.__mute = true; });
  return { browser: b, page: p, errors, src: srcPath() };
}
module.exports = { open, args, srcPath };
