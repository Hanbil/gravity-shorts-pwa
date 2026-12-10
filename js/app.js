import { DictionaryPopover } from './popover.js';

const STORAGE_OVERRIDE_KEY = 'klipjepang_clips_override_v1';

function formatTime(sec) {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

class SlideController {
  constructor(clip, index, total, callbacks) {
    this.clip = clip;
    this.index = index;
    this.total = total;
    this.callbacks = callbacks;

    this.isActiveSlide = false;
    this.activeSentenceIdx = -1;
    this.activeTokenEl = null;
    this.selectedTokenEl = null;
    this.tokenEntries = [];
    this.rafId = null;
    this.wasPlayingBeforePause = false;
    this.bufferTimer = null;

    this.el = this._buildDom();
  }

  _buildDom() {
    const slide = document.createElement('article');
    slide.className = 'clip-slide';
    slide.dataset.clipIndex = String(this.index);

    const avatarUrl = this.clip.channel_avatar_url || './icons/icon.svg';
    const durLabel = `${Math.round(this.clip.duration_sec)} dtk`;

    slide.innerHTML = `
      <section class="video-zone" aria-label="Video klip ${this.index + 1}">
        <div class="video-stage">
          <video class="native-video" playsinline webkit-playsinline preload="metadata" src="${this.clip.video_url}"></video>
          <div class="video-scrim-top" aria-hidden="true"></div>
          <div class="video-scrim-bottom" aria-hidden="true"></div>

          <div class="video-hud">
            <div class="source-pill">
              <span class="adfree-dot" aria-hidden="true"></span>
              <span class="hud-channel">${escapeHtml(this.clip.channel_name)}</span>
              <span class="hud-level">${escapeHtml(this.clip.level || 'JP')}</span>
            </div>
            <div class="counter-pill">${this.index + 1} / ${this.total}</div>
          </div>

          <div class="video-subtitle-overlay" aria-live="polite"></div>
          <div class="center-feedback" aria-hidden="true"></div>
          <div class="buffering-indicator hidden" role="status" aria-label="Memuat video">
            <span class="spinner"></span>
          </div>
          <div class="clip-progress-track" aria-hidden="true">
            <div class="clip-progress-fill"></div>
          </div>
        </div>
      </section>

      <section class="content-zone">
        <div class="transcript-focus-area">
          <div class="clip-header-strip">
            <h1 class="clip-title">${escapeHtml(this.clip.title)}</h1>
            <span class="clip-duration-badge">Bebas Iklan • ${durLabel}</span>
          </div>

          <div class="active-card-slot"></div>

          <div class="next-preview-card" role="button" tabindex="0">
            <div class="next-preview-label">Kalimat berikutnya</div>
            <div class="next-preview-ja"></div>
            <div class="next-preview-id"></div>
          </div>

          <div class="swipe-cue" aria-hidden="true">
            <span>↑ Geser 1x di mana saja untuk video berikutnya</span>
          </div>
        </div>

        <aside class="action-rail" aria-label="Kontrol klip">
          <button type="button" class="rail-btn btn-prev" title="Klip sebelumnya" aria-label="Klip sebelumnya">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg>
          </button>

          <button type="button" class="rail-btn btn-next" title="Klip berikutnya" aria-label="Klip berikutnya">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
          </button>

          <button type="button" class="rail-btn rail-btn-primary btn-play-pause" title="Putar / Jeda" aria-label="Putar atau jeda">
            <svg class="icon-pause" viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>
            <svg class="icon-play hidden" viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>
          </button>

          <button type="button" class="rail-btn btn-mute" title="Suara / Bisu" aria-label="Matikan atau nyalakan suara">
            <svg class="icon-vol-on" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
            <svg class="icon-vol-off hidden" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>
          </button>

          <button type="button" class="rail-btn btn-all-sentences" title="Lihat semua kalimat" aria-label="Lihat semua kalimat transkrip">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
          </button>

          <button type="button" class="rail-avatar-btn btn-source" title="Sumber & Lisensi CC BY 3.0" aria-label="Info sumber video">
            <img src="${avatarUrl}" alt="${escapeHtml(this.clip.channel_name)}" loading="lazy" />
          </button>

          <a href="./admin.html" class="rail-btn rail-btn-subtle" title="Admin Studio" aria-label="Buka Admin Studio">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
          </a>
        </aside>
      </section>
    `;

    this.videoEl = slide.querySelector('.native-video');
    this.videoStageEl = slide.querySelector('.video-stage');
    this.subtitleOverlayEl = slide.querySelector('.video-subtitle-overlay');
    this.centerFeedbackEl = slide.querySelector('.center-feedback');
    this.bufferingEl = slide.querySelector('.buffering-indicator');
    this.progressFillEl = slide.querySelector('.clip-progress-fill');
    this.activeCardSlot = slide.querySelector('.active-card-slot');
    this.nextPreviewCard = slide.querySelector('.next-preview-card');
    this.nextPreviewJa = slide.querySelector('.next-preview-ja');
    this.nextPreviewId = slide.querySelector('.next-preview-id');
    this.iconPlay = slide.querySelector('.icon-play');
    this.iconPause = slide.querySelector('.icon-pause');
    this.iconVolOn = slide.querySelector('.icon-vol-on');
    this.iconVolOff = slide.querySelector('.icon-vol-off');

    this._bindSlideEvents(slide);
    this.renderSentenceAt(0);
    return slide;
  }

  _bindSlideEvents(slide) {
    // Tap video to toggle play/pause (vertical drags still natively scroll .feed-scroller!)
    this.videoStageEl.addEventListener('click', () => {
      this.callbacks.onEnsureStarted?.();
      this.togglePlay(true);
    });

    slide.querySelector('.btn-prev').addEventListener('click', () => this.callbacks.onStepClip?.(-1));
    slide.querySelector('.btn-next').addEventListener('click', () => this.callbacks.onStepClip?.(1));
    slide.querySelector('.btn-play-pause').addEventListener('click', () => {
      this.callbacks.onEnsureStarted?.();
      this.togglePlay(true);
    });
    slide.querySelector('.btn-mute').addEventListener('click', () => this.callbacks.onToggleMute?.());
    slide.querySelector('.btn-all-sentences').addEventListener('click', () => this.callbacks.onOpenAllSentences?.(this));
    slide.querySelector('.btn-source').addEventListener('click', () => this.callbacks.onOpenSource?.(this));

    this.nextPreviewCard.addEventListener('click', () => {
      const nextIdx = this.activeSentenceIdx + 1;
      if (nextIdx < this.clip.sentences.length) {
        this.seekToSentence(nextIdx);
      } else {
        this.callbacks.onStepClip?.(1);
      }
    });

    this.videoEl.addEventListener('play', () => {
      this._updatePlayIcons(true);
      this._startRaf();
    });
    this.videoEl.addEventListener('pause', () => {
      this._updatePlayIcons(false);
      this._stopRaf();
    });
    this.videoEl.addEventListener('waiting', () => {
      clearTimeout(this.bufferTimer);
      this.bufferTimer = setTimeout(() => this.bufferingEl.classList.remove('hidden'), 300);
    });
    this.videoEl.addEventListener('playing', () => {
      clearTimeout(this.bufferTimer);
      this.bufferingEl.classList.add('hidden');
    });
    this.videoEl.addEventListener('canplay', () => {
      clearTimeout(this.bufferTimer);
      this.bufferingEl.classList.add('hidden');
    });
    this.videoEl.addEventListener('seeked', () => {
      if (this.isActiveSlide) this.syncTime(this.videoEl.currentTime);
    });
    this.videoEl.addEventListener('timeupdate', () => {
      if (this.isActiveSlide) this.syncTime(this.videoEl.currentTime);
    });
    this.videoEl.addEventListener('ended', () => {
      this._stopRaf();
      this.progressFillEl.style.width = '100%';
      if (this.isActiveSlide) {
        this.callbacks.onClipEnded?.(this.index);
      }
    });
  }

  setMuted(muted) {
    this.videoEl.muted = muted;
    this.iconVolOn.classList.toggle('hidden', muted);
    this.iconVolOff.classList.toggle('hidden', !muted);
  }

  preload() {
    if (this.videoEl.preload !== 'auto') {
      this.videoEl.preload = 'auto';
    }
  }

  activate(autoPlay = true, isMuted = false) {
    this.isActiveSlide = true;
    this.preload();
    this.setMuted(isMuted);

    if (this.videoEl.ended || this.videoEl.currentTime >= this.clip.duration_sec - 0.3) {
      this.videoEl.currentTime = 0;
    }
    this.syncTime(this.videoEl.currentTime);

    if (autoPlay) {
      const p = this.videoEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          this._updatePlayIcons(false);
        });
      }
    }
  }

  deactivate() {
    this.isActiveSlide = false;
    this._stopRaf();
    this.clearSelection();
    if (!this.videoEl.paused) {
      this.videoEl.pause();
    }
    this.bufferingEl.classList.add('hidden');
  }

  togglePlay(showFeedback = false) {
    if (this.videoEl.paused) {
      if (this.videoEl.ended) this.videoEl.currentTime = 0;
      const p = this.videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
      if (showFeedback) this._flashFeedback(true);
    } else {
      this.videoEl.pause();
      if (showFeedback) this._flashFeedback(false);
    }
  }

  pauseForOverlay() {
    this.wasPlayingBeforePause = !this.videoEl.paused;
    if (!this.videoEl.paused) {
      this.videoEl.pause();
    }
  }

  resumeAfterOverlay() {
    if (this.wasPlayingBeforePause && this.isActiveSlide) {
      this.wasPlayingBeforePause = false;
      const p = this.videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  seekToSentence(sentIdx, autoPlay = true) {
    const sent = this.clip.sentences[sentIdx];
    if (!sent) return;
    this.callbacks.onEnsureStarted?.();
    this.videoEl.currentTime = Math.max(0, sent.start + 0.01);
    this.renderSentenceAt(sentIdx);
    this.syncTime(this.videoEl.currentTime);
    if (autoPlay) {
      const p = this.videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  renderSentenceAt(sentIdx) {
    const sents = this.clip.sentences;
    if (!sents.length) return;
    const clamped = Math.max(0, Math.min(sents.length - 1, sentIdx));
    if (clamped === this.activeSentenceIdx && this.activeCardSlot.childElementCount > 0) return;

    this.activeSentenceIdx = clamped;
    this.activeTokenEl = null;
    this.selectedTokenEl = null;
    this.tokenEntries = [];

    const sentence = sents[clamped];
    this.subtitleOverlayEl.textContent = sentence.text_ja;

    const card = document.createElement('div');
    card.className = 'sentence-card is-active';

    const tokensRow = document.createElement('div');
    tokensRow.className = 'ja-tokens-row';

    sentence.tokens.forEach((token) => {
      if (token.pos === 'punct') {
        const span = document.createElement('span');
        span.className = 'ja-punct';
        span.textContent = token.surface;
        tokensRow.appendChild(span);
        return;
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ja-token pos-${token.pos || 'noun'}`;
      btn.setAttribute('aria-label', `${token.surface}: ${token.gloss_id || ''}`);

      const textWrap = document.createElement('span');
      textWrap.className = 'ja-token-text';
      if (token.reading) {
        const ruby = document.createElement('ruby');
        ruby.appendChild(document.createTextNode(token.surface));
        const rt = document.createElement('rt');
        rt.textContent = token.reading;
        ruby.appendChild(rt);
        textWrap.appendChild(ruby);
      } else {
        textWrap.textContent = token.surface;
      }
      btn.appendChild(textWrap);

      const gloss = document.createElement('span');
      gloss.className = 'ja-token-gloss';
      gloss.textContent = token.gloss_id || '';
      btn.appendChild(gloss);

      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.setSelectedToken(btn);
        this.callbacks.onTokenTap?.(this, token, btn);
      });

      tokensRow.appendChild(btn);
      this.tokenEntries.push({ token, el: btn });
    });

    const translation = document.createElement('p');
    translation.className = 'sentence-translation';
    translation.textContent = sentence.translation_id;

    const footer = document.createElement('div');
    footer.className = 'sentence-footer';

    const ts = document.createElement('span');
    ts.className = 'sentence-ts';
    ts.textContent = `${formatTime(sentence.start)} – ${formatTime(sentence.end)}`;

    const navGroup = document.createElement('div');
    navGroup.className = 'sentence-nav-group';

    const btnPrevSent = document.createElement('button');
    btnPrevSent.type = 'button';
    btnPrevSent.className = 'mini-pill-btn';
    btnPrevSent.textContent = '‹';
    btnPrevSent.disabled = clamped === 0;
    btnPrevSent.setAttribute('aria-label', 'Kalimat sebelumnya');
    btnPrevSent.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.seekToSentence(clamped - 1);
    });

    const btnAll = document.createElement('button');
    btnAll.type = 'button';
    btnAll.className = 'mini-pill-btn';
    btnAll.textContent = `${clamped + 1}/${sents.length} • Semua`;
    btnAll.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onOpenAllSentences?.(this);
    });

    const btnNextSent = document.createElement('button');
    btnNextSent.type = 'button';
    btnNextSent.className = 'mini-pill-btn';
    btnNextSent.textContent = '›';
    btnNextSent.disabled = clamped >= sents.length - 1;
    btnNextSent.setAttribute('aria-label', 'Kalimat berikutnya');
    btnNextSent.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.seekToSentence(clamped + 1);
    });

    navGroup.append(btnPrevSent, btnAll, btnNextSent);
    footer.append(ts, navGroup);

    card.append(tokensRow, translation, footer);
    this.activeCardSlot.innerHTML = '';
    this.activeCardSlot.appendChild(card);

    // Update compact next-sentence preview card
    const nextSent = sents[clamped + 1];
    if (nextSent) {
      this.nextPreviewCard.querySelector('.next-preview-label').textContent = `Berikutnya (${clamped + 2}/${sents.length}) • Ketuk untuk lompat`;
      this.nextPreviewJa.textContent = nextSent.text_ja;
      this.nextPreviewId.textContent = nextSent.translation_id;
    } else {
      this.nextPreviewCard.querySelector('.next-preview-label').textContent = 'Akhir klip • Ketuk atau geser ke atas';
      this.nextPreviewJa.textContent = 'Lanjut ke video pendek berikutnya →';
      this.nextPreviewId.textContent = 'Otomatis lanjut saat video selesai';
    }
  }

  setSelectedToken(el) {
    if (this.selectedTokenEl) this.selectedTokenEl.classList.remove('is-selected');
    this.selectedTokenEl = el;
    if (el) el.classList.add('is-selected');
  }

  clearSelection() {
    this.setSelectedToken(null);
  }

  syncTime(t) {
    const dur = this.videoEl.duration || this.clip.duration_sec || 1;
    const progress = Math.max(0, Math.min(1, t / dur));
    this.progressFillEl.style.width = `${(progress * 100).toFixed(2)}%`;

    // Small +0.08s visual lead compensates for compositor latency & visual perception
    const syncT = t + 0.08;
    const sents = this.clip.sentences;

    let activeIdx = -1;
    let displayIdx = 0;
    for (let i = 0; i < sents.length; i++) {
      const s = sents[i];
      if (syncT >= s.start && syncT <= s.end + 0.08) {
        activeIdx = i;
        displayIdx = i;
        break;
      }
      if (syncT >= s.start) {
        displayIdx = i;
      }
    }

    if (displayIdx !== this.activeSentenceIdx) {
      this.renderSentenceAt(displayIdx);
    }

    // During silent gaps / countdowns / music interludes, clear spoken glow cleanly
    if (activeIdx === -1) {
      if (this.activeTokenEl) {
        this.activeTokenEl.classList.remove('is-speaking');
        this.activeTokenEl = null;
      }
      const curSent = sents[displayIdx];
      if (curSent && syncT > curSent.end + 1.4) {
        this.subtitleOverlayEl.textContent = '';
      }
      return;
    }

    this.subtitleOverlayEl.textContent = sents[activeIdx].text_ja;

    let matchedEl = null;
    for (let i = 0; i < this.tokenEntries.length; i++) {
      const { token, el } = this.tokenEntries[i];
      if (token.start != null && token.end != null && syncT >= token.start && syncT <= token.end + 0.04) {
        matchedEl = el;
        break;
      }
    }
    // If inside the sentence right between comma pauses, pick the closest active/upcoming token only if within 0.12s
    if (!matchedEl) {
      for (let i = 0; i < this.tokenEntries.length; i++) {
        const { token, el } = this.tokenEntries[i];
        if (token.start != null && token.end != null && Math.abs(syncT - token.start) <= 0.12) {
          matchedEl = el;
          break;
        }
      }
    }

    if (matchedEl !== this.activeTokenEl) {
      if (this.activeTokenEl) this.activeTokenEl.classList.remove('is-speaking');
      this.activeTokenEl = matchedEl;
      if (matchedEl) matchedEl.classList.add('is-speaking');
    }
  }

  _startRaf() {
    this._stopRaf();
    const tick = () => {
      if (this.videoEl.paused || !this.isActiveSlide) return;
      this.syncTime(this.videoEl.currentTime);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _stopRaf() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _updatePlayIcons(playing) {
    this.iconPause.classList.toggle('hidden', !playing);
    this.iconPlay.classList.toggle('hidden', playing);
  }

  _flashFeedback(isNowPlaying) {
    this.centerFeedbackEl.innerHTML = isNowPlaying
      ? '<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>'
      : '<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
    this.centerFeedbackEl.classList.add('show');
    clearTimeout(this._fbTimer);
    this._fbTimer = setTimeout(() => this.centerFeedbackEl.classList.remove('show'), 420);
  }
}

class GravityShortsApp {
  constructor() {
    this.clips = [];
    this.slides = [];
    this.activeIndex = 0;
    this.hasStarted = false;
    this.isMuted = false;
    this.toastTimer = null;

    this.shellEl = document.getElementById('app-shell');
    this.feedScrollerEl = document.getElementById('feed-scroller');

    this.startOverlay = document.getElementById('start-overlay');
    this.startPreviewEl = document.getElementById('start-clip-preview');
    this.btnStart = document.getElementById('btn-start-watching');

    this.sheetModal = document.getElementById('transcript-sheet-modal');
    this.sheetTitle = document.getElementById('sheet-title');
    this.sheetList = document.getElementById('sheet-transcript-list');
    this.sheetClose = document.getElementById('sheet-close');

    this.sourceModal = document.getElementById('source-modal');
    this.srcAvatar = document.getElementById('src-avatar');
    this.srcChannel = document.getElementById('src-channel');
    this.srcTitle = document.getElementById('src-title');
    this.srcMeta = document.getElementById('src-meta');
    this.srcLicense = document.getElementById('src-license');
    this.srcYtLink = document.getElementById('src-yt-link');
    this.srcClose = document.getElementById('src-close');
    this.toastEl = document.getElementById('toast');

    this.popover = new DictionaryPopover(this.shellEl, {
      onClose: () => {
        const slide = this.slides[this.activeIndex];
        slide?.clearSelection();
        if (this.sheetModal.classList.contains('hidden')) {
          slide?.resumeAfterOverlay();
        }
      },
    });
  }

  async boot() {
    this._registerServiceWorker();
    this._bindGlobalEvents();

    try {
      const clips = await this._loadClips();
      this.clips = clips.filter((c) => c.status !== 'draft');
      if (!this.clips.length) throw new Error('Daftar klip kosong');

      const first = this.clips[0];
      this.startPreviewEl.textContent = `${this.clips.length} klip bebas iklan • Mulai dari "${first.title}" (${Math.round(first.duration_sec)} dtk)`;

      this._renderAllSlides();
      this._setupSnapObserver();
    } catch (err) {
      this.startPreviewEl.textContent = `Gagal memuat klip: ${err.message}`;
      this.showToast('Gagal memuat data klip.');
    }
  }

  async _loadClips() {
    try {
      const saved = localStorage.getItem(STORAGE_OVERRIDE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.clips) && parsed.clips.length && parsed.clips[0].video_url) {
          return parsed.clips;
        }
      }
    } catch {
      // ignore stale storage
    }
    const res = await fetch('./data/clips.json?v=2.1', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : data.clips || [];
  }

  _renderAllSlides() {
    this.feedScrollerEl.innerHTML = '';
    this.slides = this.clips.map((clip, idx) => {
      const controller = new SlideController(clip, idx, this.clips.length, {
        onEnsureStarted: () => this._dismissStartOverlay(false),
        onStepClip: (delta) => this.scrollToClip(this.activeIndex + delta),
        onToggleMute: () => this._toggleMuteAll(),
        onTokenTap: (slide, token, el) => {
          slide.pauseForOverlay();
          this.popover.open(token, el);
        },
        onOpenAllSentences: (slide) => this._openFullTranscriptSheet(slide),
        onOpenSource: (slide) => this._openSourceSheet(slide),
        onClipEnded: (endedIdx) => {
          this.popover.close();
          this.showToast('Lanjut ke klip berikutnya...');
          this.scrollToClip(endedIdx + 1);
        },
      });
      this.feedScrollerEl.appendChild(controller.el);
      return controller;
    });
  }

  _setupSnapObserver() {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
            const idx = Number(entry.target.dataset.clipIndex);
            this._setActiveSlide(idx);
          }
        });
      },
      { root: this.feedScrollerEl, threshold: [0.65] }
    );
    this.slides.forEach((s) => observer.observe(s.el));
    this.slides[0]?.preload();
    this.slides[1]?.preload();
  }

  _setActiveSlide(idx) {
    if (idx === this.activeIndex && this.slides[idx]?.isActiveSlide) return;
    this.popover.close();
    this.sheetModal.classList.add('hidden');
    this.sourceModal.classList.add('hidden');

    this.slides.forEach((s, i) => {
      if (i !== idx) s.deactivate();
    });

    this.activeIndex = idx;
    this.slides[idx]?.activate(this.hasStarted, this.isMuted);
    // Preload next slide for instant 0ms playback on next swipe!
    const nextIdx = (idx + 1) % this.slides.length;
    this.slides[nextIdx]?.preload();
  }

  scrollToClip(targetIdx) {
    if (!this.slides.length) return;
    const total = this.slides.length;
    const wrapped = ((targetIdx % total) + total) % total;
    const targetSlide = this.slides[wrapped];
    if (!targetSlide) return;
    this._dismissStartOverlay(false);
    this.feedScrollerEl.scrollTo({ top: targetSlide.el.offsetTop, behavior: 'smooth' });
  }

  _dismissStartOverlay(startPlayback = true) {
    if (this.hasStarted) return;
    this.hasStarted = true;
    this.startOverlay.classList.add('hidden');
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        // ignore
      }
    }
    if (startPlayback) {
      this.slides[this.activeIndex]?.activate(true, this.isMuted);
    }
  }

  _toggleMuteAll() {
    this.isMuted = !this.isMuted;
    this.slides.forEach((s) => s.setMuted(this.isMuted));
    this.showToast(this.isMuted ? 'Suara dimatikan' : 'Suara dinyalakan');
  }

  _openFullTranscriptSheet(slide) {
    slide.pauseForOverlay();
    this.sheetTitle.textContent = slide.clip.title;
    this.sheetList.innerHTML = '';

    slide.clip.sentences.forEach((sent, idx) => {
      const card = document.createElement('div');
      card.className = `sentence-card ${idx === slide.activeSentenceIdx ? 'is-active' : ''}`;
      card.style.cursor = 'pointer';

      const tokensRow = document.createElement('div');
      tokensRow.className = 'ja-tokens-row';
      tokensRow.style.marginBottom = '14px';

      sent.tokens.forEach((token) => {
        if (token.pos === 'punct') {
          const sp = document.createElement('span');
          sp.className = 'ja-punct';
          sp.textContent = token.surface;
          tokensRow.appendChild(sp);
          return;
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ja-token pos-${token.pos || 'noun'}`;
        btn.style.fontSize = '18px';
        const txt = document.createElement('span');
        txt.className = 'ja-token-text';
        if (token.reading) {
          const ruby = document.createElement('ruby');
          ruby.appendChild(document.createTextNode(token.surface));
          const rt = document.createElement('rt');
          rt.textContent = token.reading;
          ruby.appendChild(rt);
          txt.appendChild(ruby);
        } else {
          txt.textContent = token.surface;
        }
        btn.appendChild(txt);
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.popover.open(token, btn);
        });
        tokensRow.appendChild(btn);
      });

      const tr = document.createElement('p');
      tr.className = 'sentence-translation';
      tr.style.marginBottom = '6px';
      tr.textContent = sent.translation_id;

      const ts = document.createElement('div');
      ts.className = 'sentence-ts';
      ts.textContent = `${formatTime(sent.start)} – ${formatTime(sent.end)} • Ketuk kartu untuk lompat`;

      card.append(tokensRow, tr, ts);
      card.addEventListener('click', () => {
        this.sheetModal.classList.add('hidden');
        slide.seekToSentence(idx, true);
      });
      this.sheetList.appendChild(card);
    });

    this.sheetModal.classList.remove('hidden');
  }

  _closeFullTranscriptSheet() {
    this.sheetModal.classList.add('hidden');
    if (!this.popover.isOpen) {
      this.slides[this.activeIndex]?.resumeAfterOverlay();
    }
  }

  _openSourceSheet(slide) {
    const clip = slide.clip;
    slide.pauseForOverlay();
    this.srcAvatar.src = clip.channel_avatar_url || './icons/icon.svg';
    this.srcChannel.textContent = `${clip.channel_name} • Level ${clip.level || 'JP'}`;
    this.srcTitle.textContent = clip.title;
    const srcStart = clip.source_start_sec ?? clip.start_sec;
    const srcEnd = clip.source_end_sec ?? clip.end_sec;
    this.srcMeta.textContent = `Potongan klip ${formatTime(srcStart)} – ${formatTime(srcEnd)} (${Math.round(clip.duration_sec)} detik), diputar native tanpa iklan.`;
    this.srcLicense.textContent = `Lisensi: ${clip.license || 'CC BY 3.0'} (Atribusi Creative Commons — dipotong 30–60 detik dari video asli kreator untuk edukasi Bahasa Jepang).`;
    this.srcYtLink.href = `https://youtu.be/${clip.youtube_video_id}?t=${Math.floor(srcStart)}`;
    this.sourceModal.classList.remove('hidden');
  }

  _closeSourceSheet() {
    this.sourceModal.classList.add('hidden');
    this.slides[this.activeIndex]?.resumeAfterOverlay();
  }

  _bindGlobalEvents() {
    this.btnStart.addEventListener('click', () => this._dismissStartOverlay(true));

    this.sheetClose.addEventListener('click', () => this._closeFullTranscriptSheet());
    this.sheetModal.addEventListener('click', (ev) => {
      if (ev.target === this.sheetModal) this._closeFullTranscriptSheet();
    });

    this.srcClose.addEventListener('click', () => this._closeSourceSheet());
    this.sourceModal.addEventListener('click', (ev) => {
      if (ev.target === this.sourceModal) this._closeSourceSheet();
    });

    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        this.popover.close();
        if (!this.sheetModal.classList.contains('hidden')) this._closeFullTranscriptSheet();
        if (!this.sourceModal.classList.contains('hidden')) this._closeSourceSheet();
        return;
      }
      if (!this.hasStarted) return;
      if (ev.key === 'ArrowDown' || ev.key === 'j') {
        ev.preventDefault();
        this.scrollToClip(this.activeIndex + 1);
      } else if (ev.key === 'ArrowUp' || ev.key === 'k') {
        ev.preventDefault();
        this.scrollToClip(this.activeIndex - 1);
      } else if (ev.key === ' ') {
        ev.preventDefault();
        this.slides[this.activeIndex]?.togglePlay(true);
      } else if (ev.key.toLowerCase() === 'm') {
        this._toggleMuteAll();
      }
    });
  }

  showToast(message) {
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.add('hidden'), 2000);
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new GravityShortsApp();
  app.boot();
});
