import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import test from 'node:test';
import assert from 'node:assert/strict';
let html=fs.readFileSync(new URL(process.env.VIDEO_SPEED_TEST_HTML||'src/index.template.html',new URL('../',import.meta.url)),'utf8');
const payload=html.match(/<script id="self-extract-payload"[^>]*>([\s\S]*?)<\/script>/)?.[1];
if(payload) html=gunzipSync(Buffer.from(payload.trim(),'base64')).toString('utf8');
const css=html.match(/<style>([\s\S]*?)<\/style>/)[1];
// Parse only the actual workspace markup, never script strings or a DOM mock.
const workspace=html.slice(html.indexOf('<div class="ready-grid"'),html.indexOf('<input class="sr-only" id="videoInput"'));
function ancestors(id){
 const stack=[];
 for(const m of workspace.matchAll(/<\/?([a-z][\w:-]*)\b[^>]*>/gi)){
  const token=m[0],tag=m[1].toLowerCase();
  if(token.startsWith('</')){assert.equal(stack.pop()?.tag,tag,'balanced workspace markup');continue;}
  const ownId=token.match(/\bid="([^"]+)"/)?.[1];
  if(ownId===id)return stack.map(node=>node.id);
  if(!token.endsWith('/>')&&!['input','img','br','hr','source','path'].includes(tag))stack.push({tag,id:ownId});
 }
 throw new Error(`Missing ${id}`);
}
test('Converted result is a separate workspace region outside the settings column',()=>{
 assert.deepEqual(ancestors('convertResult'),['readyView']);
 assert.deepEqual(ancestors('resultPreview'),['readyView','convertResult',undefined]);
 assert.match(workspace,/<section[^>]*id="convertResult"[^>]*aria-labelledby="resultPreviewTitle"/);
});
test('Desktop places the converted result under the source and keeps settings separate',()=>{
 assert.match(css,/grid-template-areas:\s*"source settings"\s*"result settings"/);
 for(const [selector,area]of [['preview-pane','source'],['info-pane','settings'],['convert-result','result']])assert.match(css,new RegExp('\\.'+selector+'\\s*\\{[^}]*grid-area:\\s*'+area));
});
test('A roomy desktop keeps compact settings beside the result without fixing expanded controls',()=>{
 assert.match(css,/@media \(min-width: 900px\) and \(min-height: 720px\)[\s\S]*?\.ready-grid:has\(\.convert-result:not\(\[hidden\]\)\)[\s\S]*?#outputOptions\[open\][\s\S]*?position: sticky/);
 assert.doesNotMatch(css,/\.info-pane[^{}]*\{[^{}]*position:\s*fixed/);
});
test('Narrow workflow keeps speed controls immediately after the source, followed by the result',()=>{
 const mobile=css.slice(css.indexOf('@media (max-width: 760px)'));
 assert.match(mobile,/grid-template-areas:\s*"source"\s*"settings"\s*"result"/);
 assert.match(workspace, /<\/div>\s*<div id="mobileSpeedSlot"><\/div>\s*<details class="source-details">/);
 assert.ok(ancestors('mobileSpeedSlot').includes('sourcePreviewSection'));
 assert.ok(ancestors('speedPresetRange').includes('desktopSpeedSlot'));
 assert.match(html, /mobileSpeedLayout.matches \? '#mobileSpeedSlot' : '#desktopSpeedSlot'/);
 for (const id of ['speedPresetRange','speedInput']) assert.equal([...workspace.matchAll(new RegExp('id="'+id+'"','g'))].length,1);
});
test('Source and result have distinct visible bilingual titles and source replacement lives with the source',()=>{
 assert.match(html,/<h2[^>]*id="sourcePreviewTitle"[^>]*data-i18n="sourcePreviewTitle">元動画<\/h2>/);
 assert.match(html,/<h2[^>]*id="resultPreviewTitle"[^>]*tabindex="-1"[^>]*data-i18n="resultPreviewTitle">変換後の動画<\/h2>/);
 assert.match(html,/sourcePreviewTitle: 'Original video'/);assert.match(html,/resultPreviewTitle: 'Converted video'/);
 assert.ok(ancestors('replaceVideoButton').includes('sourcePreviewSection'));
 assert.equal(ancestors('speedInput').includes('sourcePreviewSection'),false);
});
test('The introduction is one short sentence with no promotional heading',()=>{
 assert.doesNotMatch(html,/introTitle|動画の速度と仕上がり時間を調整/);
 assert.match(html,/<h1[^>]*class="brand-name"/);
 assert.match(html,/data-i18n="lead">動画の再生速度を0.25〜4倍に変えて、MP4で保存できます。/);
 assert.match(html,/Change video speed from 0.25× to 4× and save it as an MP4/);
 for(const text of ['目標時間から倍率を逆算することもできます。','You can also calculate the required speed from a target duration.'])assert.equal(html.includes(text),false,text);
});
test('Live-preview explanation appears once inside the current-speed card, not below its section heading',()=>{
 const start=workspace.indexOf('<div class="speed-selector">'),end=workspace.indexOf('<div class="speed-input-row">');
 assert.match(workspace.slice(start,end),/<p class="speed-selector-copy" data-i18n="speedSettingsBody">倍率を変えると、プレビューにも反映されます。<\/p>/);
 assert.equal([...workspace.matchAll(/data-i18n="speedSettingsBody"/g)].length,1);
 assert.equal(workspace.slice(workspace.indexOf('id="speedSettingsTitle"'),start).includes('data-i18n="speedSettingsBody"'),false);
 assert.match(html,/speedSettingsBody: 'Speed changes are applied to the preview immediately.'/);
});
test('Duration, optional settings and the single conversion action follow their natural order',()=>{
 const speedEnd=workspace.indexOf('id="targetResult"'),options=workspace.indexOf('id="outputOptions"'),convert=workspace.indexOf('id="convertButton"'),progress=workspace.indexOf('id="convertProgress"'),cancel=workspace.indexOf('id="cancelConvertButton"');
 assert.ok(speedEnd<options&&options<convert&&convert<progress&&progress<cancel);
 assert.match(workspace,/<details class="output-options" id="outputOptions">/);
 for (const id of ['outputNameInput','preservePitchInput','noAudioInput']) assert.ok(ancestors(id).includes('outputOptions'));
 assert.ok(!ancestors('convertButton').includes('outputOptions'));
 assert.equal([...workspace.matchAll(/id="convertButton"/g)].length,1);
 assert.match(workspace,/<div class="duration-toolbar">[\s\S]*?id="originalDurationValue"[\s\S]*?id="afterDurationValue"[\s\S]*?id="targetDurationButton"/);
});
test('Save stays at the top of the result rather than below the video',()=>{
 assert.match(workspace,/<div class="result-heading">[\s\S]*?id="downloadResultButton"[\s\S]*?<div class="result-preview">/);
 assert.equal([...workspace.matchAll(/id="downloadResultButton"/g)].length,1);
 assert.ok(ancestors('showResultButton').includes('settingsPane'));
});

test('Mobile hides the privacy badge and provides an unfiltered file picker in each input state', () => {
 const mobile = css.slice(css.indexOf('@media (max-width: 760px)'), css.indexOf('@media (max-width: 420px)'));
 assert.match(mobile, /\.local-badge\s*\{\s*display:\s*none;/);
 assert.match(css, /\.mobile-file-action\s*\{\s*display:\s*none;/);
 assert.match(mobile, /\.mobile-file-action\s*\{\s*display:\s*inline-flex;/);
 assert.match(html, /<input class="sr-only" id="videoInput" type="file" accept="video\/\*[^"]*" hidden>/);
 assert.match(html, /<input class="sr-only" id="fileInput" type="file" hidden>/);
 for (const id of ['chooseFileButton', 'retryFileButton', 'replaceFileButton']) {
   assert.match(html, new RegExp('id="' + id + '"[^>]*data-i18n="chooseFile"'));
 }
 assert.match(html, /chooseFile: 'ファイルから選ぶ'/);
 assert.match(html, /chooseFile: 'Browse files'/);
 assert.match(mobile, /\.drop-instruction\s*\{\s*display:\s*none;/);
 assert.match(html, /<p class="drop-instruction" data-i18n="dropBody">動画をここにドロップ<\/p>/);
 assert.match(html, /dropBody: 'Drop a video here'/);
 assert.doesNotMatch(html, /filePickerHint|file-picker-hint|写真アプリで開けない場合|if the photo picker cannot open/i);
});

test('Quality presets remain one row of native radios with a visible keyboard focus', () => {
 const qualityRules = [...css.matchAll(/\.quality-options\s*\{([^}]+)\}/g)];
 assert.equal(qualityRules.length, 1);
 assert.match(qualityRules[0][1], /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
 assert.match(css, /\.quality-option input:focus-visible \+ span\s*\{\s*outline:/);
 assert.match(workspace, /class="quality-options" role="radiogroup"/);
 assert.deepEqual([...workspace.matchAll(/type="radio" name="quality" value="(\w+)"[^>]*>/g)].map(m => m[1]), ['high', 'standard', 'small']);
 assert.match(workspace, /name="quality" value="standard" checked/);
 assert.match(workspace, /data-i18n="qualitySmall">軽量</);
 assert.match(html, /qualitySmall: '軽量'/);
});

test('The drop-area folder uses a downward arrow', () => {
 assert.match(html, /<div class="drop-icon" aria-hidden="true">\s*<svg[^>]*>.*<path d="M12 10v6m-2\.5-2\.5 2\.5 2\.5 2\.5-2\.5"\/><\/svg>/);
});
