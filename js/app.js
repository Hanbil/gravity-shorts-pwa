import { DictionaryPopover } from './popover.js';

const STORAGE_OVERRIDE_KEY = 'klipjepang_clips_override_v1';
const LAST_FIRST_CLIP_KEY = 'klipjepang_last_first_clip_id';

function formatTime(sec) {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

class ChunkedRandomClipBag {
  constructor(manifest, overrideClips = null) {
    this.manifest = manifest;
    this.overrideClips = overrideClips;
    this.version = manifest?.version || '4.0';
    this.chunks = Array.isArray(manifest?.chunks) ? manifest.chunks : [];
    this.chunkOrder = [];
    this.chunkCursor = 0;
    this.loadedCache = new Map();
    this.inFlight = null;
    this.queue = [];
    this.lastId = null;
    try {
      this.lastId = localStorage.getItem(LAST_FIRST_CLIP_KEY);
    } catch {
      // ignore storage errors
    }
  }

  async init() {
    if (this.overrideClips?.length) {
      this.queue = shuffleArray(this.overrideClips);
      this._avoidRepeatFront();
      return;
    }
    if (!this.chunks.length) throw new Error('Manifest klip kosong');
    this.chunkOrder = shuffleArray(this.chunks);
    this.chunkCursor = 0;
    // Load first random chunk immediately so playback starts in <300ms
    await this._loadNextChunkIntoQueue(true);
    // Warm up a second random chunk in background so feeds blend across chunks immediately
    if (this.chunks.length > 1) {
      this._ensurePrefetch();
    }
  }

  _avoidRepeatFront() {
    if (this.queue.length > 1 && this.lastId && this.queue[0].clip_id === this.lastId) {
      const swapIdx = 1 + Math.floor(Math.random() * (this.queue.length - 1));
      [this.queue[0], this.queue[swapIdx]] = [this.queue[swapIdx], this.queue[0]];
    }
  }

  async _fetchChunkClips(chunkMeta) {
    if (this.loadedCache.has(chunkMeta.id)) {
      return this.loadedCache.get(chunkMeta.id);
    }
    const sep = chunkMeta.url.includes('?') ? '&' : '?';
    const res = await fetch(`${chunkMeta.url}${sep}v=${encodeURIComponent(this.version)}`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Chunk ${chunkMeta.id} HTTP ${res.status}`);
    const data = await res.json();
    const clips = (Array.isArray(data) ? data : data.clips || []).filter((c) => c.status !== 'draft');
    // Keep up to 6 chunks cached in RAM (~300 clips) so memory stays lean even with 1,000+ clips
    if (this.loadedCache.size >= 6) {
      const oldestKey = this.loadedCache.keys().next().value;
      this.loadedCache.delete(oldestKey);
    }
    this.loadedCache.set(chunkMeta.id, clips);
    return clips;
  }

  async _loadNextChunkIntoQueue(isInitial = false) {
    if (this.overrideClips?.length || !this.chunks.length) return;
    if (this.chunkCursor >= this.chunkOrder.length) {
      this.chunkOrder = shuffleArray(this.chunks);
      this.chunkCursor = 0;
    }
    const chunkMeta = this.chunkOrder[this.chunkCursor++];
    const clips = await this._fetchChunkClips(chunkMeta);
    const shuffled = shuffleArray(clips);
    if (isInitial || this.queue.length === 0) {
      this.queue.push(...shuffled);
      this._avoidRepeatFront();
    } else {
      // Interleave newly fetched chunk clips into the upcoming queue for rich cross-chunk variety
      const head = this.queue.slice(0, 3);
      const tail = shuffleArray([...this.queue.slice(3), ...shuffled]);
      this.queue = [...head, ...tail];
    }
  }

  _ensurePrefetch() {
    if (this.overrideClips?.length || this.inFlight || this.chunks.length <= 1) return;
    this.inFlight = this._loadNextChunkIntoQueue(false)
      .catch(() => {
        // retry silently on next slide step
      })
      .finally(() => {
        this.inFlight = null;
      });
  }

  next(recordAsFirst = false) {
    if (this.queue.length === 0) {
      // Fallback synchronously from any cached clips while next chunk loads
      const fallbackPool = this.overrideClips?.length
        ? this.overrideClips
        : Array.from(this.loadedCache.values()).flat();
      if (!fallbackPool.length) return null;
      this.queue = shuffleArray(fallbackPool);
      this._avoidRepeatFront();
    }

    const chosen = this.queue.shift();
    this.lastId = chosen.clip_id;

    if (this.queue.length < 15) {
      this._ensurePrefetch();
    }

    if (recordAsFirst) {
      try {
        localStorage.setItem(LAST_FIRST_CLIP_KEY, chosen.clip_id);
      } catch {
        // ignore storage errors
      }
    }
    return chosen;
  }
}

class SlideController {
  constructor(clip, slideIndex, callbacks) {
    this.clip = clip;
    this.slideIndex = slideIndex;
    this.callbacks = callbacks;

    this.isActiveSlide = false;
    this.isMediaAttached = false;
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
    slide.dataset.slideIndex = String(this.slideIndex);

    const avatarUrl = this.clip.channel_avatar_url || './icons/icon.svg';
    const durLabel = `${Math.round(this.clip.duration_sec)} dtk`;

    slide.innerHTML = `
      <section class="video-zone" aria-label="Video klip">
        <div class="video-stage">
          <video class="native-video" playsinline webkit-playsinline preload="none"></video>
          <div class="video-scrim-bottom" aria-hidden="true"></div>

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
            <span class="clip-duration-badge">${durLabel}</span>
          </div>

          <div class="active-card-slot"></div>

          <div class="next-preview-card" role="button" tabindex="0">
            <div class="next-preview-label">Kalimat berikutnya</div>
            <div class="next-preview-ja"></div>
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
    this.iconPlay = slide.querySelector('.icon-play');
    this.iconPause = slide.querySelector('.icon-pause');
    this.iconVolOn = slide.querySelector('.icon-vol-on');
    this.iconVolOff = slide.querySelector('.icon-vol-off');

    this._bindSlideEvents(slide);
    this.renderSentenceAt(0);
    return slide;
  }

  _bindSlideEvents(slide) {
    this.videoStageEl.addEventListener('click', () => {
      // If auto-muted by browser policy, first tap unmutes smoothly without pausing
      if (this.callbacks.onVideoTapUnmute?.()) return;
      this.togglePlay(true);
    });

    slide.querySelector('.btn-prev').addEventListener('click', () => this.callbacks.onStepClip?.(-1));
    slide.querySelector('.btn-next').addEventListener('click', () => this.callbacks.onStepClip?.(1));
    slide.querySelector('.btn-play-pause').addEventListener('click', () => {
      this.callbacks.onUserGesture?.();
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
        this.callbacks.onClipEnded?.(this.slideIndex);
      }
    });
    this.videoEl.addEventListener('error', () => {
      if (!this.isMediaAttached || this._retriedOnce) return;
      this._retriedOnce = true;
      setTimeout(() => {
        if (!this.isMediaAttached) return;
        this.videoEl.src = this.clip.video_url;
        this.videoEl.load();
        if (this.isActiveSlide) {
          const p = this.videoEl.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      }, 1200);
    });
  }

  attachMedia(preloadMode = 'metadata') {
    if (!this.isMediaAttached) {
      this.videoEl.src = this.clip.video_url;
      this.isMediaAttached = true;
    }
    this.videoEl.preload = preloadMode;
  }

  releaseMedia() {
    this.deactivate();
    if (this.isMediaAttached) {
      this.videoEl.removeAttribute('src');
      this.videoEl.load();
      this.isMediaAttached = false;
    }
  }

  setMuted(muted) {
    this.videoEl.muted = muted;
    this.iconVolOn.classList.toggle('hidden', muted);
    this.iconVolOff.classList.toggle('hidden', !muted);
  }

  activate(isMuted = false) {
    this.isActiveSlide = true;
    this.attachMedia('auto');
    this.setMuted(isMuted);

    if (this.videoEl.ended || this.videoEl.currentTime >= this.clip.duration_sec - 0.3) {
      this.videoEl.currentTime = 0;
    }
    this.syncTime(this.videoEl.currentTime);

    const playPromise = this.videoEl.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Mobile browser blocked unmuted autoplay: fall back instantly to muted autoplay with subtle unmute pill
        if (!this.videoEl.muted) {
          this.setMuted(true);
          this.callbacks.onAutoMutedFallback?.();
          const mutedAttempt = this.videoEl.play();
          if (mutedAttempt && typeof mutedAttempt.catch === 'function') {
            mutedAttempt.catch(() => this._updatePlayIcons(false));
          }
        } else {
          this._updatePlayIcons(false);
        }
      });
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
    this.attachMedia('auto');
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
    this.callbacks.onUserGesture?.();
    this.attachMedia('auto');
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
        this.callbacks.onUserGesture?.();
        this.setSelectedToken(btn);
        this.callbacks.onTokenTap?.(this, token, btn);
      });

      tokensRow.appendChild(btn);
      this.tokenEntries.push({ token, el: btn });
    });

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

    card.append(tokensRow, footer);
    this.activeCardSlot.innerHTML = '';
    this.activeCardSlot.appendChild(card);

    const nextSent = sents[clamped + 1];
    if (nextSent) {
      this.nextPreviewCard.querySelector('.next-preview-label').textContent = `Berikutnya (${clamped + 2}/${sents.length}) • Ketuk untuk lompat`;
      this.nextPreviewJa.textContent = nextSent.text_ja;
    } else {
      this.nextPreviewCard.querySelector('.next-preview-label').textContent = 'Akhir klip • Ketuk atau geser ke atas';
      this.nextPreviewJa.textContent = 'Lanjut ke video pendek berikutnya →';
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

    const syncT = t + 0.04;
    const sents = this.clip.sentences;

    let activeIdx = -1;
    let displayIdx = 0;
    for (let i = 0; i < sents.length; i++) {
      const s = sents[i];
      if (syncT >= s.start - 0.04 && syncT <= s.end + 0.06) {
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

    if (activeIdx === -1) {
      if (this.activeTokenEl) {
        this.activeTokenEl.classList.remove('is-speaking');
        this.activeTokenEl = null;
      }
      const curSent = sents[displayIdx];
      if (curSent && syncT > curSent.end + 1.0) {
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
    this.clipPool = [];
    this.bag = null;
    this.slides = [];
    this.activeIndex = 0;
    this.isMuted = false;
    this.autoMutedByBrowser = false;
    this.snapObserver = null;
    this.toastTimer = null;

    this.shellEl = document.getElementById('app-shell');
    this.feedScrollerEl = document.getElementById('feed-scroller');
    this.unmuteBannerEl = document.getElementById('unmute-banner');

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
      const { manifest, overrideClips } = await this._loadClipSource();
      this.bag = new ChunkedRandomClipBag(manifest, overrideClips);
      await this.bag.init();
      this._initSnapObserver();

      // Seed initial 4 random clips (first clip guaranteed different from previous launch!)
      this._appendRandomSlide(true);
      this._appendRandomSlide(false);
      this._appendRandomSlide(false);
      this._appendRandomSlide(false);

      // Immediately activate slide 0 with ZERO startup popup!
      this._setActiveSlide(0);
    } catch (err) {
      this.showToast(`Gagal memuat klip: ${err.message}`);
    }
  }

  async _loadClipSource() {
    try {
      const saved = localStorage.getItem(STORAGE_OVERRIDE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.clips) && parsed.clips.length && parsed.clips[0].video_url) {
          return {
            manifest: { version: parsed.version || 'override', chunks: [] },
            overrideClips: parsed.clips.filter((c) => c.status !== 'draft'),
          };
        }
      }
    } catch {
      // ignore stale storage
    }

    const res = await fetch('./data/manifest.json?v=4.0', { cache: 'no-cache' });
    if (res.ok) {
      const manifest = await res.json();
      if (Array.isArray(manifest.chunks) && manifest.chunks.length) {
        return { manifest, overrideClips: null };
      }
    }

    // Legacy fallback if manifest.json is absent
    const legacyRes = await fetch('./data/clips.json?v=3.1', { cache: 'no-cache' });
    if (!legacyRes.ok) throw new Error(`HTTP ${legacyRes.status}`);
    const data = await legacyRes.json();
    const clips = (Array.isArray(data) ? data : data.clips || []).filter((c) => c.status !== 'draft');
    return { manifest: { version: data.version || '3.1', chunks: [] }, overrideClips: clips };
  }

  _initSnapObserver() {
    this.snapObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
            const idx = Number(entry.target.dataset.slideIndex);
            this._setActiveSlide(idx);
          }
        });
      },
      { root: this.feedScrollerEl, threshold: [0.65] }
    );
  }

  _appendRandomSlide(isFirst = false) {
    const clip = this.bag.next(isFirst);
    if (!clip) return null;
    const slideIdx = this.slides.length;
    const controller = new SlideController(clip, slideIdx, {
      onUserGesture: () => this._unlockAudioIfAutoMuted(),
      onVideoTapUnmute: () => {
        if (this.autoMutedByBrowser) {
          this._unlockAudioIfAutoMuted();
          return true;
        }
        return false;
      },
      onAutoMutedFallback: () => {
        this.isMuted = true;
        this.autoMutedByBrowser = true;
        this.slides.forEach((s) => s.setMuted(true));
        this.unmuteBannerEl.classList.remove('hidden');
      },
      onStepClip: (delta) => {
        this._unlockAudioIfAutoMuted();
        this.scrollToSlide(this.activeIndex + delta);
      },
      onToggleMute: () => this._toggleMuteAll(),
      onTokenTap: (slide, token, el) => {
        slide.pauseForOverlay();
        this.popover.open(token, el);
      },
      onOpenAllSentences: (slide) => this._openFullTranscriptSheet(slide),
      onOpenSource: (slide) => this._openSourceSheet(slide),
      onClipEnded: (endedIdx) => {
        this.popover.close();
        this.scrollToSlide(endedIdx + 1);
      },
    });
    controller.setMuted(this.isMuted);
    this.slides.push(controller);
    this.feedScrollerEl.appendChild(controller.el);
    this.snapObserver.observe(controller.el);
    return controller;
  }

  _ensureInfiniteBuffer(currentIdx) {
    // Always keep at least 3 random slides queued ahead for seamless endless scrolling
    while (this.slides.length <= currentIdx + 3) {
      this._appendRandomSlide(false);
    }
    // Keep only nearby slides [currentIdx - 1 .. currentIdx + 1] attached to hardware media decoders
    this.slides.forEach((slide, i) => {
      const dist = Math.abs(i - currentIdx);
      if (dist > 2) {
        slide.releaseMedia();
      } else if (i === currentIdx + 1) {
        slide.attachMedia('auto');
      } else if (i === currentIdx - 1) {
        slide.attachMedia('metadata');
      }
    });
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
    this._ensureInfiniteBuffer(idx);
    this.slides[idx]?.activate(this.isMuted);
  }

  scrollToSlide(targetIdx) {
    if (targetIdx < 0) {
      this.showToast('Sudah di klip paling awal');
      return;
    }
    this._ensureInfiniteBuffer(targetIdx);
    const targetSlide = this.slides[targetIdx];
    if (!targetSlide) return;
    this.feedScrollerEl.scrollTo({ top: targetSlide.el.offsetTop, behavior: 'smooth' });
  }

  _unlockAudioIfAutoMuted() {
    if (!this.autoMutedByBrowser) return;
    this.autoMutedByBrowser = false;
    this.isMuted = false;
    this.unmuteBannerEl.classList.add('hidden');
    this.slides.forEach((s) => s.setMuted(false));
    const active = this.slides[this.activeIndex];
    if (active && active.videoEl.paused) {
      const p = active.videoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    this.showToast('Suara dinyalakan');
  }

  _toggleMuteAll() {
    if (this.autoMutedByBrowser) {
      this._unlockAudioIfAutoMuted();
      return;
    }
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

      const ts = document.createElement('div');
      ts.className = 'sentence-ts';
      ts.textContent = `${formatTime(sent.start)} – ${formatTime(sent.end)} • Ketuk kartu untuk lompat`;

      card.append(tokensRow, ts);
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
    this.unmuteBannerEl.addEventListener('click', () => this._unlockAudioIfAutoMuted());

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
      if (ev.key === 'ArrowDown' || ev.key === 'j') {
        ev.preventDefault();
        this._unlockAudioIfAutoMuted();
        this.scrollToSlide(this.activeIndex + 1);
      } else if (ev.key === 'ArrowUp' || ev.key === 'k') {
        ev.preventDefault();
        this._unlockAudioIfAutoMuted();
        this.scrollToSlide(this.activeIndex - 1);
      } else if (ev.key === ' ') {
        ev.preventDefault();
        this._unlockAudioIfAutoMuted();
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
