// CSS contracts complement native resize/keyboard/wheel checks; they do not perform layout.
import fs from 'node:fs';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import test from 'node:test';
const input=new URL(process.env.VIDEO_SPEED_TEST_HTML||'src/index.template.html',new URL('../',import.meta.url));
let html=fs.readFileSync(input,'utf8');const payload=html.match(/<script id="self-extract-payload"[^>]*>([\s\S]*?)<\/script>/)?.[1];if(payload)html=gunzipSync(Buffer.from(payload.trim(),'base64')).toString('utf8');
const css=html.match(/<style>([\s\S]*?)<\/style>/)[1];
function rule(selector){const escaped=selector.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');const found=css.match(new RegExp(escaped+'\\s*\\{([^}]+)\\}'));assert.ok(found,`Missing ${selector}`);return found[1];}
test('Only open native modal dialogs lock both root and body background scrolling',()=>{
  assert.match(rule('html:has(dialog:modal),body:has(dialog:modal)'),/overflow\s*:\s*hidden/);
});
test('Existing Help shell retains its fixed header and shrinkable inner scroll body',()=>{
  assert.match(rule('#helpDialog[open]'),/display\s*:\s*flex/);assert.match(rule('#helpDialog[open]'),/flex-direction\s*:\s*column/);
  assert.match(rule('.dialog-header'),/flex\s*:\s*0 0 auto/);assert.match(rule('.dialog-body'),/min-height\s*:\s*0/);assert.match(rule('.dialog-body'),/overflow-y\s*:\s*auto/);
});
test('Keyboard activations inside Help do not close it as backdrop clicks',()=>{
  const binding=html.match(/      helpDialog\.addEventListener\('click', event => \{[\s\S]*?^      \}\);/m)?.[0];
  assert.ok(binding);
  let closeCount=0, callback;
  const helpDialog={addEventListener:(_event,handler)=>{callback=handler;},close:()=>{closeCount++;},getBoundingClientRect:()=>({left:50,top:50,right:500,bottom:500})};
  vm.runInNewContext(binding,{helpDialog});
  callback({target:{},clientX:0,clientY:0});
  callback({target:helpDialog,clientX:100,clientY:100});
  assert.equal(closeCount,0);
  callback({target:helpDialog,clientX:20,clientY:20});
  assert.equal(closeCount,1);
});
test('Existing decorative shield precedes truthful local-processing labels',()=>{
  const badge=html.match(/<div class="local-badge">([\s\S]*?)<\/div>/)[1];assert.match(badge,/<svg[^>]*aria-hidden="true"/);assert.match(badge,/M12 3 5 6v5/);assert.ok(badge.indexOf('<svg')<badge.indexOf('data-i18n="localBadge"'));assert.ok(html.includes('Fully local processing'));assert.ok(html.includes('完全ローカル処理'));
});
test('Narrow English header can wrap its title without shrinking language and Help actions',()=>{
  const narrow=css.slice(css.indexOf('@media (max-width: 420px)'));
  const brand=narrow.match(/\.brand-name\s*\{([^}]+)\}/)?.[1]||'';
  const actions=narrow.match(/\.header-actions\s*\{([^}]+)\}/)?.[1]||'';
  assert.match(brand,/white-space\s*:\s*normal/);
  assert.match(brand,/overflow-wrap\s*:\s*anywhere/);
  assert.doesNotMatch(css,/\.version-badge/);
  assert.match(actions,/flex-shrink\s*:\s*0/);
});
for(const reducedMotion of [false,true])test(`Change settings reveals its focused input without changing values; reduced motion ${reducedMotion}`,()=>{
  const callbacks=new Map(),calls=[],frames=[];const input={value:'2.00',focus:options=>calls.push(['focus','input',options]),scrollIntoView:options=>calls.push(['scroll','input',options])};
  const title={scrollIntoView:options=>calls.push(['scroll','heading',options])};const button={addEventListener:(type,fn)=>callbacks.set(type,fn)};
  const bindings=html.split('\n').find(line=>line.includes("$('#editSettingsButton').addEventListener('click'"));assert.ok(bindings);
  const context={$:selector=>({'#editSettingsButton':button,'#speedInput':input,'#speedSettingsTitle':title})[selector],requestAnimationFrame:fn=>frames.push(fn),matchMedia:()=>({matches:reducedMotion})};
  vm.runInNewContext(bindings,context);callbacks.get('click')();frames.forEach(fn=>fn());
  assert.equal(input.value,'2.00');assert.deepEqual(calls.map(c=>c.slice(0,2)),[['focus','input'],['scroll','input']]);
  assert.equal(calls[0][2].preventScroll,true);assert.equal(calls[1][2].block,'center');assert.equal(calls[1][2].behavior,reducedMotion?'auto':'smooth');
});

// Keep these source contracts separate from the real-browser geometry checks.
test('Preview does not stretch to the settings column and uses natural video ratio',()=>{
  assert.match(rule('.preview-pane'), /align-self\s*:\s*start/);
  assert.match(rule('.preview-frame'), /height\s*:\s*auto/);
  assert.match(rule('.preview-frame'), /min-height\s*:\s*0/);
  for (const selector of ['.preview-frame video', '.result-preview video']) {
    assert.match(rule(selector), /height\s*:\s*auto/);
    assert.match(rule(selector), /object-fit\s*:\s*contain/);
    assert.doesNotMatch(rule(selector), /aspect-ratio\s*:\s*16\/9/);
  }
});
test('App uses flat backgrounds without gradients',()=>{
  assert.doesNotMatch(css, /(?:linear|radial|conic)-gradient\s*\(/i);
});
test('Mobile hides only the app footer at the existing responsive breakpoint',()=>{
  const mobile=css.slice(css.indexOf('@media (max-width: 760px)'),css.indexOf('@media (max-width: 420px)'));
  assert.match(mobile, /footer\s*\{[^}]*display\s*:\s*none/);
  assert.doesNotMatch(rule('footer'), /display\s*:\s*none/);
});
test('Privacy help describes local processing without catalog branding',()=>{
  assert.doesNotMatch(html, /Browser Kitty/);
  assert.match(html, /このアプリから外部サーバーへアップロードしません/);
  assert.match(html, /This app does not upload it to any server/);
});
