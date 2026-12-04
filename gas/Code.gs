/**
 * iPad 電量監控站的「鬧鐘」＋「網頁即時觸發端點」
 * 1. 每 30 分鐘定時請 GitHub 跑一次抓電量的流程（coolokey/ipad-battery-monitor）。
 * 2. 部署為網頁應用程式後，提供 doGet() 讓監控站網頁按下按鈕時能立刻觸發更新（含 3 分鐘冷卻保護）。
 *
 * GitHub 金鑰存在「指令碼屬性」GITHUB_TOKEN，不寫在程式碼裡。
 * 這把金鑰只有「啟動這個專案自動流程」的權限。
 */
var REPO = 'coolokey/ipad-battery-monitor';
var WORKFLOW = 'monitor.yml';
var EVERY_MINUTES = 30;
var TRIGGER_TAG = 'every-' + EVERY_MINUTES + 'm';
var COOLDOWN_SECONDS = 180;

/** 呼叫 GitHub API 觸發 workflow_dispatch */
function dispatchWorkflow_() {
  var token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) throw new Error('尚未設定 GITHUB_TOKEN');
  var res = UrlFetchApp.fetch('https://api.github.com/repos/' + REPO + '/actions/workflows/' + WORKFLOW + '/dispatches', {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    },
    payload: JSON.stringify({ ref: 'main' }),
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code !== 204) {
    throw new Error('啟動失敗 HTTP ' + code + '：' + res.getContentText().slice(0, 200));
  }
}

/** 由定時觸發器呼叫：請 GitHub 跑一次監控流程 */
function tick() {
  ensureTrigger_();
  dispatchWorkflow_();
  console.log('已請 GitHub 更新電量');
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/** 由監控站網頁「立即更新」按鈕呼叫（含 3 分鐘冷卻保護） */
function doGet(e) {
  var lock = LockService.getScriptLock();
  var locked = lock.tryLock(5000);
  if (!locked) {
    return jsonOut_({ ok: false, status: 'busy', message: '目前有其他連線正在觸發更新，請稍後再試' });
  }
  try {
    var cache = CacheService.getScriptCache();
    var lastStr = cache.get('last_trigger_ms');
    var now = Date.now();
    if (lastStr) {
      var elapsedSec = Math.floor((now - Number(lastStr)) / 1000);
      var waitSec = COOLDOWN_SECONDS - elapsedSec;
      if (waitSec > 0) {
        return jsonOut_({
          ok: true,
          status: 'cooldown',
          waitSec: waitSec,
          message: '剛剛已觸發更新，請稍候再試'
        });
      }
    }
    dispatchWorkflow_();
    cache.put('last_trigger_ms', String(now), COOLDOWN_SECONDS);
    return jsonOut_({
      ok: true,
      status: 'triggered',
      message: '已通知後台向 Jamf 抓取最新電量，約 40 秒後自動更新'
    });
  } catch (err) {
    return jsonOut_({
      ok: false,
      status: 'error',
      message: String(err && err.message ? err.message : err)
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * 觸發器頻率跟程式不一致時，自動換成新的觸發器。
 */
function ensureTrigger_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('TRIGGER_TAG') === TRIGGER_TAG) return;
  var oldTriggers = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === 'tick';
  });
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(EVERY_MINUTES).create();
  oldTriggers.forEach(function (t) { ScriptApp.deleteTrigger(t); });
  props.setProperty('TRIGGER_TAG', TRIGGER_TAG);
  console.log('觸發器已改成每 ' + EVERY_MINUTES + ' 分鐘一次');
}

/** 第一次設定：建立每 30 分鐘的觸發器，並立刻試跑一次 */
function setup() {
  if (typeof BOOT_TOKEN !== 'undefined' && BOOT_TOKEN) {
    PropertiesService.getScriptProperties().setProperty('GITHUB_TOKEN', BOOT_TOKEN);
  }
  PropertiesService.getScriptProperties().deleteProperty('TRIGGER_TAG');
  tick();
  console.log('設定完成：每 ' + EVERY_MINUTES + ' 分鐘觸發一次');
}
