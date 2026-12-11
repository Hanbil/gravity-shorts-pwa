const STORAGE_OVERRIDE_KEY = 'klipjepang_clips_override_v1';

let dataset = { version: '1.0', language_pair: 'ja-id', clips: [] };
let selectedIdx = 0;

const clipListEl = document.getElementById('admin-clip-list');
const previewFrameEl = document.getElementById('preview-frame');
const durStatusEl = document.getElementById('dur-status');
const fieldTitle = document.getElementById('field-title');
const fieldLevel = document.getElementById('field-level');
const fieldStart = document.getElementById('field-start');
const fieldEnd = document.getElementById('field-end');
const sentencesEditorEl = document.getElementById('sentences-editor');
const statusEl = document.getElementById('admin-status');
const newYtUrlInput = document.getElementById('new-yt-url');
const cliPreviewEl = document.getElementById('cli-preview');

function setStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.style.color = isError ? '#fb7185' : '#34d399';
}

async function loadDataset() {
  try {
    const saved = localStorage.getItem(STORAGE_OVERRIDE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed.clips) && parsed.clips.length) {
        dataset = parsed;
        setStatus('Memuat draft perubahan lokal dari browser.');
        return;
      }
    }
  } catch {
    // ignore storage parse error
  }
  const manifestRes = await fetch('./data/manifest.json?v=4.0', { cache: 'no-cache' });
  if (manifestRes.ok) {
    const manifest = await manifestRes.json();
    if (Array.isArray(manifest.chunks) && manifest.chunks.length) {
      const allClips = [];
      for (const ch of manifest.chunks) {
        const cRes = await fetch(`${ch.url}?v=${encodeURIComponent(manifest.version || '4.0')}`, { cache: 'no-cache' });
        if (cRes.ok) {
          const cData = await cRes.json();
          allClips.push(...(cData.clips || []));
        }
      }
      dataset = { version: manifest.version || '4.0', language_pair: 'ja-id', clips: allClips };
      setStatus(`Memuat ${allClips.length} klip dari ${manifest.chunks.length} chunk.`);
      return;
    }
  }
  const res = await fetch('./data/clips.json', { cache: 'no-cache' });
  const data = await res.json();
  dataset = Array.isArray(data) ? { version: '1.0', language_pair: 'ja-id', clips: data } : data;
}

function renderClipList() {
  clipListEl.innerHTML = '';
  dataset.clips.forEach((clip, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `clip-item ${idx === selectedIdx ? 'active' : ''}`;
    btn.innerHTML = `
      <div class="clip-item-title">${escapeHtml(clip.title)}</div>
      <div class="clip-item-meta">${escapeHtml(clip.channel_name)} • ${escapeHtml(clip.level || 'JP')} • ${clip.duration_sec.toFixed(1)}s</div>
    `;
    btn.addEventListener('click', () => {
      selectedIdx = idx;
      renderClipList();
      renderEditor();
    });
    clipListEl.appendChild(btn);
  });
}

function updateDurationBadge(startSec, endSec) {
  const dur = Math.round((endSec - startSec) * 100) / 100;
  const valid = dur >= 30 && dur <= 60;
  durStatusEl.className = `dur-status ${valid ? 'dur-ok' : 'dur-bad'}`;
  durStatusEl.textContent = valid
    ? `Durasi valid PRD: ${dur.toFixed(2)}s (30–60 detik)`
    : `Perhatian: Durasi ${dur.toFixed(2)}s di luar batas PRD (30–60 detik)`;
  return dur;
}

function renderEditor() {
  const clip = dataset.clips[selectedIdx];
  if (!clip) return;

  if (clip.video_url) {
    previewFrameEl.innerHTML = `<video src="${escapeHtml(clip.video_url)}" controls playsinline style="width:100%;height:100%;background:#000;"></video>`;
  } else {
    const startFloor = Math.floor(clip.start_sec);
    const endCeil = Math.ceil(clip.end_sec);
    previewFrameEl.innerHTML = `<iframe src="https://www.youtube.com/embed/${encodeURIComponent(clip.youtube_video_id)}?start=${startFloor}&end=${endCeil}&rel=0&playsinline=1" title="Preview YouTube" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
  }

  fieldTitle.value = clip.title || '';
  fieldLevel.value = clip.level || 'N4';
  fieldStart.value = clip.start_sec;
  fieldEnd.value = clip.end_sec;
  updateDurationBadge(clip.start_sec, clip.end_sec);

  sentencesEditorEl.innerHTML = '';
  clip.sentences.forEach((sent, sIdx) => {
    const box = document.createElement('div');
    box.className = 'sent-editor';
    box.innerHTML = `
      <div class="sent-ja">${escapeHtml(sent.text_ja)}</div>
      <div class="sent-ts">Timestamp: ${sent.start}s – ${sent.end}s • ${sent.tokens.length} token</div>
      <label>
        Terjemahan Bahasa Indonesia
        <textarea rows="2" data-sent-idx="${sIdx}">${escapeHtml(sent.translation_id)}</textarea>
      </label>
    `;
    box.querySelector('textarea').addEventListener('input', (ev) => {
      clip.sentences[sIdx].translation_id = ev.target.value;
    });
    sentencesEditorEl.appendChild(box);
  });
}

function bindEvents() {
  const syncMeta = () => {
    const clip = dataset.clips[selectedIdx];
    if (!clip) return;
    clip.title = fieldTitle.value;
    clip.level = fieldLevel.value;
    clip.start_sec = parseFloat(fieldStart.value) || 0;
    clip.end_sec = parseFloat(fieldEnd.value) || 0;
    clip.duration_sec = updateDurationBadge(clip.start_sec, clip.end_sec);
    renderClipList();
  };

  fieldTitle.addEventListener('input', syncMeta);
  fieldLevel.addEventListener('change', syncMeta);
  fieldStart.addEventListener('change', () => {
    syncMeta();
    renderEditor();
  });
  fieldEnd.addEventListener('change', () => {
    syncMeta();
    renderEditor();
  });

  document.getElementById('btn-save-local').addEventListener('click', () => {
    localStorage.setItem(STORAGE_OVERRIDE_KEY, JSON.stringify(dataset));
    setStatus('Disimpan ke preview lokal! Kembali ke Feed untuk melihat hasil edit.');
  });

  document.getElementById('btn-export-json').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(dataset, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'clips.json';
    a.click();
    URL.revokeObjectURL(url);
    setStatus('File clips.json berhasil diekspor.');
  });

  document.getElementById('input-import-json').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const clips = Array.isArray(parsed) ? parsed : parsed.clips;
      if (!Array.isArray(clips) || !clips.length) throw new Error('Format JSON tidak memiliki array clips');
      dataset = { version: '1.0', language_pair: 'ja-id', clips };
      selectedIdx = 0;
      renderClipList();
      renderEditor();
      setStatus(`Berhasil mengimpor ${clips.length} klip.`);
    } catch (err) {
      setStatus(`Gagal impor JSON: ${err.message}`, true);
    }
  });

  document.getElementById('btn-reset-default').addEventListener('click', async () => {
    localStorage.removeItem(STORAGE_OVERRIDE_KEY);
    await loadDataset();
    selectedIdx = 0;
    renderClipList();
    renderEditor();
    setStatus('Data dikembalikan ke data/clips.json bawaan.');
  });

  newYtUrlInput.addEventListener('input', () => {
    const url = newYtUrlInput.value.trim() || 'URL_YOUTUBE';
    cliPreviewEl.textContent = `python3 scripts/clip_youtube.py --videos "${url}" --out data/raw_clips.json`;
  });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

(async function init() {
  await loadDataset();
  bindEvents();
  renderClipList();
  renderEditor();
})();
