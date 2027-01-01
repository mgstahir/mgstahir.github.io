// Darood Pak — VOICE SYSTEM (separate packet/module)
// User-sent v16 hybrid voice engine, applied 2026-12-31 at his order.
// DO NOT CHANGE in future updates without his explicit order.
// Offline (19.3): early-version (16.7-18.0) logic restored at user order
// 2027-01-01. Online word-match unchanged.
// Online: regex word-match. Native bridge presents equivalent level scale.
'use strict';

// ==========================================
// HYBRID VOICE ENGINE
// ==========================================
let listening = false, recognition = null, lastCountTime = 0, lastCountedIndex = -1;
let audioStream = null, audioSource = null, audioGain = null, analyser = null, acousticTimer = null, usingAcousticFallback = false;

function countDuroodOccurrences(text) {
  const clean = String(text || '').toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[،۔,.!?؟]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const urduMatches = clean.match(/(صلی|صلي|صل|سلی|سلي)\s*(اللہ|الله|الہ|اله)?[\s\S]{1,35}?(وسلم|وسلّم|و\s*سلم|سلم)/g);
  const romanMatches = clean.match(/(salla|sala|sall)[\s\S]{2,40}?(wasallam|wassalam|wasalam|sallam)/g);
  return (urduMatches ? urduMatches.length : 0) + (romanMatches ? romanMatches.length : 0);
}

// Burst state shared by web analyser path and native bridge path.
// 1916: user's v16 voice engine applied exactly (his order):
// level > 7 starts speech, level > 11 marks peak, silence
// > 400 ms ends it, duration 1800-2300 ms counts once,
// with a 1200 ms guard between counts.
let speechStart = 0, silenceStart = 0, peakReached = false;
function _resetBurst() {
  speechStart = 0; silenceStart = 0; peakReached = false;
}
// RESTORED early-version logic (16.7-18.0, user said offline counting was
// excellent then; restored at his order 2027-01-01): level > 4 starts,
// level > 5 peak, silence > 400ms ends, duration 1500-3500ms counts once,
// 1200ms guard. Native bridge level scale also restored to rms*3.2*420
// in MainActivity.java, exactly as the early versions. The 19.1/19.2
// v16 packet (level>7/>11 on a 4x hotter native scale, 1800-2300ms)
// moved the meter but rejected his recitation, so it did not count.
function _oldProcessLevel(level) {
  document.getElementById('meterBar').style.width = Math.min(100, Math.max(0, level)) + '%';
  const now = Date.now();
  if (level > 4) {
    if (speechStart === 0) speechStart = now;
    silenceStart = 0;
    if (level > 5) peakReached = true;
  } else if (speechStart > 0) {
    if (silenceStart === 0) silenceStart = now;
    if (now - silenceStart > 400) {
      const duration = silenceStart - speechStart;
      if (peakReached && duration >= 1500 && duration <= 3500 && (now - lastCountTime > 1200)) {
        lastCountTime = now;
        increment(false);
        document.getElementById('status').textContent = '✓ صَلَّى اللّٰهُ عَلَيْهِ وَآلِهِ وَسَلَّمَ';
      }
      speechStart = 0; silenceStart = 0; peakReached = false;
    }
  }
}
// Native acoustic bridge callbacks (packed app only): level scale
// matches the web path below (gain 3.2, level = rms * 420).
window.__acousticLevel = function (level) {
  if (!listening || !usingAcousticFallback) return;
  _oldProcessLevel(level);
};
window.__acousticError = function (code) {
  document.getElementById('meterWrap').style.display = 'none';
  document.getElementById('status').textContent = (code === 'permission')
    ? 'مائیک کی اجازت نہیں ملی'
    : 'مائیکروفون شروع نہیں ہو سکا، دوبارہ کوشش کریں';
};

async function startOfflineAcousticMode() {
  // Packed app: native AudioRecord bridge (getUserMedia unreliable
  // in WebView); levels feed the same old logic above.
  if (window.AndroidAcoustic && window.AndroidAcoustic.start) {
    usingAcousticFallback = true;
    _resetBurst();
    document.getElementById('meterWrap').style.display = 'block';
    try { window.AndroidAcoustic.start(); return; } catch (e) { /* fall through to web path */ }
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    document.getElementById('status').textContent = 'آپ کے براؤزر میں مائیک کی سہولت دستیاب نہیں ہے';
    return;
  }
  usingAcousticFallback = true;
  document.getElementById('meterWrap').style.display = 'block';
  try {
    if (!audioStream) {
      audioStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    }
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') await audioCtx.resume();
    audioSource = audioCtx.createMediaStreamSource(audioStream);
    audioGain = audioCtx.createGain();
    audioGain.gain.value = 3.2;
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    audioSource.connect(audioGain);
    audioGain.connect(analyser);

    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    _resetBurst();

    if (acousticTimer) clearInterval(acousticTimer);
    acousticTimer = setInterval(() => {
      if (!listening) return;
      analyser.getByteTimeDomainData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) {
        const v = (dataArray[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / dataArray.length);
      const level = Math.min(100, Math.round(rms * 420));
      _oldProcessLevel(level);
    }, 70);
  } catch (e) {
    document.getElementById('status').textContent = 'مائیکروفون کی اجازت درکار ہے';
  }
}

function stopOfflineAcousticMode() {
  if (window.AndroidAcoustic && window.AndroidAcoustic.stop) {
    try { window.AndroidAcoustic.stop(); } catch (e) {}
  }
  _resetBurst();
  document.getElementById('meterWrap').style.display = 'none';
  document.getElementById('meterBar').style.width = '0%';
  if (acousticTimer) clearInterval(acousticTimer);
  if (audioSource) { try { audioSource.disconnect(); } catch(e) {} audioSource = null; }
  if (audioGain) { try { audioGain.disconnect(); } catch(e) {} audioGain = null; }
  analyser = null;
  if (audioStream) {
    audioStream.getTracks().forEach(t => t.stop());
    audioStream = null;
  }
}

let countedInCurrentSegment = 0;
function toggleMic() {
  const btn = document.getElementById('micBtn');
  const st = document.getElementById('status');
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  if (listening) {
    listening = false;
    usingAcousticFallback = false;
    if (recognition) { try { recognition.stop(); } catch(e) {} }
    stopOfflineAcousticMode();
    btn.classList.remove('listening');
    btn.textContent = '🎙️ بول کر گنتی (Mic)';
    st.textContent = 'مائیک بند کر دیا گیا';
    return;
  }

  listening = true;
  countedInCurrentSegment = 0;
  lastCountedIndex = -1;
  btn.classList.add('listening');
  btn.textContent = '⏹️ سن رہا ہے... (بند کریں)';

  if (!navigator.onLine || !SR) {
    // Offline: intensity (loudness/pitch envelope + duration).
    st.textContent = 'آف لائن آواز موڈ آن — درود پڑھیں';
    startOfflineAcousticMode();
    return;
  }

  recognition = new SR();
  recognition.lang = 'ur-PK';
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.preferOffline = false;

  recognition.onstart = () => { st.textContent = 'سن رہا ہے — صَلَّى اللّٰهُ عَلَيْهِ وَآلِهِ وَسَلَّمَ پڑھیں'; };

  recognition.onresult = (e) => {
    const idx = e.results.length - 1;
    if (idx !== lastCountedIndex) {
      lastCountedIndex = idx;
      countedInCurrentSegment = 0;
    }
    const transcript = e.results[idx][0].transcript.trim();
    if (!transcript) return;

    const matchesNow = countDuroodOccurrences(transcript);
    if (matchesNow > countedInCurrentSegment) {
      const diff = matchesNow - countedInCurrentSegment;
      countedInCurrentSegment = matchesNow;
      for (let i = 0; i < diff; i++) increment(false);
      st.textContent = '✓ صَلَّى اللّٰهُ عَلَيْهِ وَآلِهِ وَسَلَّمَ';
    }
  };

  recognition.onerror = (e) => {
    if (e.error === 'network' || e.error === 'service-not-allowed' || e.error === 'offline-unavailable') {
      // No network recognition: switch to offline intensity mode.
      try { recognition.stop(); } catch (err) {}
      st.textContent = 'آف لائن آواز موڈ آن — درود پڑھیں';
      startOfflineAcousticMode();
    } else if (e.error === 'not-allowed') {
      listening = false;
      btn.classList.remove('listening');
      btn.textContent = '🎙️ بول کر گنتی (Mic)';
      st.textContent = 'مائیک کی اجازت نہیں ملی';
    } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
      st.textContent = 'مائیکروفون میں مسئلہ آیا، دوبارہ کوشش کریں۔';
    }
  };

  recognition.onend = () => {
    if (listening && !usingAcousticFallback) {
      lastCountedIndex = -1;
      countedInCurrentSegment = 0;
      try { recognition.start(); } catch(err) {}
    }
  };

  try { recognition.start(); } catch(e) { listening = false; btn.classList.remove('listening'); btn.textContent = '🎙️ بول کر گنتی (Mic)'; st.textContent = 'آواز پہچان شروع نہیں ہو سکی، دوبارہ کوشش کریں۔'; }
}

