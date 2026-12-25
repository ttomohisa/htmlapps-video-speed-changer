'use strict';
// Real conversion and normal decoding. Synthetic inputs never leave the test host.
const { strict: assert } = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const dist = path.resolve(process.argv[2] || path.join(__dirname, '../dist'));

function clips(dir) {
  const definitions = [
    { name: 'constant', spec: '160x90:rate=15:duration=2', rate: 2, frames: 30, seconds: 2 },
    { name: 'irregular', spec: '64x48:rate=25:duration=0.24', rate: 1.5, frames: 6, seconds: .605,
      // The 73 ms tail differs from the preceding 41 ms interval.
      args: ['-fps_mode', 'passthrough', '-enc_time_base', '1:1000',
        '-bsf:v', "setts=ts='if(eq(N,0),0,if(eq(N,1),83,if(eq(N,2),207,if(eq(N,3),249,if(eq(N,4),491,532)))))':duration=73:time_base=1/1000",
        '-video_track_timescale', '1000'] }
  ];
  for (const clip of definitions) {
    clip.file = path.join(dir, clip.name + '.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc2=size=' + clip.spec,
      '-an', '-c:v', 'libx264', '-bf', '0', '-pix_fmt', 'yuv420p', ...(clip.args || []), clip.file]);
    clip.input = inspect(clip.file);
    assert.equal(clip.input.pts.length, clip.frames, 'unexpected fixture frame count');
    near(clip.input.duration, clip.seconds, 'unexpected fixture duration');
  }
  return definitions;
}

function inspect(file) {
  // Do not bypass edit lists. Packet count alone misses a discarded final sample.
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=duration,nb_frames:frame=best_effort_timestamp_time', '-of', 'json', file]));
  const track = probe.streams[0];
  return { duration: Number(track.duration), coded: Number(track.nb_frames),
    pts: probe.frames.map(row => Number(row.best_effort_timestamp_time)) };
}

function near(actual, target, label) {
  // MP4 edit lists and the browser's duration are rounded to the movie clock.
  assert(Math.abs(actual - target) <= .0011, label + ' expected ' + target + ', got ' + actual);
}

async function check(browser, dir, file, clip) {
  const mt = file.includes('.mt.');
  let server;
  const context = await browser.newContext({ offline: !mt, acceptDownloads: true, serviceWorkers: 'block' });
  try {
    let url = pathToFileURL(path.join(dist, file)).href;
    if (mt) {
      const html = fs.readFileSync(path.join(dist, file));
      server = http.createServer((req, res) => {
        if (req.url !== '/') { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8',
          'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' });
        res.end(html);
      });
      await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
      url = 'http://127.0.0.1:' + server.address().port + '/';
    }
    const errors = [];
    await context.route(/^https?:/, route => {
      if (mt && route.request().isNavigationRequest() && route.request().url() === url) return route.continue();
      errors.push('unexpected HTTP request');
      return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('websocket', () => errors.push('unexpected WebSocket'));
    await page.goto(url);
    const runtime = await page.locator('[data-bk-info]').getAttribute('data-variant');
    assert.equal(runtime, mt ? 'multi-thread' : 'single-thread');
    assert.equal(await page.evaluate(() => crossOriginIsolated), mt);
    await page.locator('#videoInput').setInputFiles(clip.file);
    await page.locator('#speedInput').fill(String(clip.rate));
    await page.locator('#speedInput').press('Tab');
    await page.locator('#convertButton').click();
    await page.waitForFunction(() => document.querySelector('#resultPreview').readyState > 0 ||
      document.querySelector('#convertError').textContent.trim(), null, { timeout: 90000 });
    assert.equal((await page.locator('#convertError').innerText()).trim(), '');
    const preview = await page.locator('#resultPreview').evaluate(video => video.duration);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#downloadResultButton').click()]);
    const output = path.join(dir, file + '-' + clip.name + '.mp4');
    await download.saveAs(output);
    const result = inspect(output);
    assert.equal(result.coded, clip.frames, 'encoded frames');
    assert.equal(result.pts.length, clip.frames, 'visible frames after applying MP4 edits');
    near(result.duration, clip.seconds / clip.rate, 'video track duration');
    near(preview, clip.seconds / clip.rate, 'browser duration');
    result.pts.forEach((time, i) => near(time, clip.input.pts[i] / clip.rate, 'frame ' + i));
    assert.deepEqual(errors, []);
    console.log(file, clip.name, runtime, result.pts.length, 'frames', result.duration, 'seconds');
  } finally {
    await context.close();
    if (server) server.close();
  }
}

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speed-export-'));
  let browser;
  try {
    const inputs = clips(dir);
    browser = await chromium.launch({ channel: 'chrome' });
    for (const file of ['index.html', 'index.mt.html', 'index.self-extract.html', 'index.mt.self-extract.html']) {
      for (const clip of inputs) await check(browser, dir, file, clip);
    }
  } finally {
    await browser?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
