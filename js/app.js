import { ClipPlayer } from './player.js';
import { TranscriptView, formatTime } from './transcript.js';
import { DictionaryPopover } from './popover.js';

const STORAGE_OVERRIDE_KEY = 'klipjepang_clips_override_v1';

class GravityShortsApp {
  constructor() {
    this.clips = [];
    this.currentIndex = 0;
    this.hasStarted = false;
    this.errorStreak = 0;
    this.toastTimer = null;

    this.shellEl = document.getElementById('app-shell');
    this.videoStageEl = document.querySelector('.video-stage');
    this.videoHudEl = document.getElementById('video-hud');
    this.hudChannelEl = document.getElementById('hud-channel');
    this.hudLevelEl = document.getElementById('hud-level');
    this.hudCounterEl = document.getElementById('hud-counter');
    this.progressFillEl = document.getElementById('clip-progress-fill');
    this.bufferingEl = document.getElementById('buffering-indicator');
    this.centerFeedbackEl = document.getElementById('center-feedback');
    this.gestureLayerEl = document.getElementById('video-gesture-layer');

    this.clipTitleEl = document.getElementById('clip-title');
    this.clipDurEl = document.getElementById('clip-duration-badge');
    this.transcriptViewportEl = document.getElementById('transcript-viewport');
    this.transcriptListEl = document.getElementById('transcript-list');
    this.subtitleOverlayEl = document.getElementById('video-subtitle-overlay');

    this.btnPrev = document.getElementById('btn-prev');
    this.btnNext = document.getElementById('btn-next');
    this.btnNextInline = document.getElementById('btn-next-inline');
    this.btnPlayPause = document.getElementById('btn-play-pause');
    this.iconPlay = document.getElementById('icon-play');
    this.iconPause = document.getElementById('icon-pause');
    this.btnMute = document.getElementById('btn-mute');
    this.iconVolOn = document.getElementById('icon-vol-on');
    this.iconVolOff = document.getElementById('icon-vol-off');
    this.btnSource = document.getElementById('btn-source');
    this.railAvatarImg = document.getElementById('rail-avatar-img');

    this.startOverlay = document.getElementById('start-overlay');
    this.startPreviewEl = document.getElementById('start-clip-preview');
    this.btnStart = document.getElementById('btn-start-watching');

    this.sourceModal = document.getElementById('source-modal');
    this.srcAvatar = document.getElementById('src-avatar');
    this.srcChannel = document.getElementById('src-channel');
    this.srcTitle = document.getElementById('src-title');
    this.srcMeta = document.getElementById('src-meta');
    this.srcYtLink = document.getElementById('src-yt-link');
    this.srcClose = document.getElementById('src-close');
    this.toastEl = document.getElementById('toast');

    this.transcript = new TranscriptView(
      this.transcriptViewportEl,
      this.transcriptListEl,
      this.subtitleOverlayEl,
      {
        onTokenTap: (token, el) => {
          this.player.pauseForLookup();
          this.popover.open(token, el);
        },
        onSentenceSeek: (sentence) => {
          if (!this.hasStarted) this._dismissStartOverlay();
          this.popover.close();
          this.player.seekTo(sentence.start, true);
        },
      }
    );

    this.popover = new DictionaryPopover(this.shellEl, {
      onClose: () => {
        this.transcript.clearSelection();
        this.player.resumeAfterLookup();
      },
    });

    this.player = new ClipPlayer('yt-player-mount', {
      onReady: () => {
        this.errorStreak = 0;
      },
      onTimeUpdate: (t, progress) => {
        this.progressFillEl.style.width = `${(progress * 100).toFixed(2)}%`;
        this.transcript.syncTime(t, false);
      },
      onPlayStateChange: (playing) => {
        this.iconPause.classList.toggle('hidden', !playing);
        this.iconPlay.classList.toggle('hidden', playing);
        this.videoHudEl.classList.toggle('is-dimmed', playing);
      },
      onMuteChange: (muted) => {
        this.iconVolOn.classList.toggle('hidden', muted);
        this.iconVolOff.classList.toggle('hidden', !muted);
      },
      onBuffering: (isBuffering) => {
        this.bufferingEl.classList.toggle('hidden', !isBuffering);
      },
      onClipEnd: () => {
        this.popover.close();
        this.showToast('Lanjut ke klip berikutnya...');
        this.goToClip(this.currentIndex + 1, true);
      },
      onError: (code) => {
        this.errorStreak += 1;
        this.showToast(`Video tidak tersedia (kode ${code}), melewati klip...`);
        if (this.errorStreak < this.clips.length) {
          setTimeout(() => this.goToClip(this.currentIndex + 1, this.hasStarted), 900);
        }
      },
    });
  }

  async boot() {
    this._registerServiceWorker();
    this._bindControls();
    this._bindSwipeGestures();
    this._bindKeyboard();

    try {
      const clips = await this._loadClips();
      this.clips = clips.filter((c) => c.status !== 'draft');
      if (!this.clips.length) throw new Error('Daftar klip kosong');

      const first = this.clips[0];
      this.startPreviewEl.textContent = `${this.clips.length} klip siap diputar • Mulai dari "${first.title}" (${Math.round(first.duration_sec)} dtk)`;

      this._renderClipMeta(first, 0);
      this.transcript.renderClip(first);
      await this.player.init(first);
    } catch (err) {
      this.startPreviewEl.textContent = `Gagal memuat data klip: ${err.message}`;
      this.showToast('Gagal memuat data klip.');
    }
  }

  async _loadClips() {
    try {
      const saved = localStorage.getItem(STORAGE_OVERRIDE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.clips) && parsed.clips.length) {
          return parsed.clips;
        }
      }
    } catch {
      // Fallback to bundled clips.json
    }
    const res = await fetch('./data/clips.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : data.clips || [];
  }

  _dismissStartOverlay() {
    if (this.hasStarted) return;
    this.hasStarted = true;
    this.startOverlay.classList.add('hidden');
    // Unlock SpeechSynthesis quietly on iOS Safari within user gesture
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        // ignore
      }
    }
    this.player.play();
  }

  goToClip(nextIndex, autoPlay = true) {
    if (!this.clips.length) return;
    this.popover.close();
    this.sourceModal.classList.add('hidden');

    const total = this.clips.length;
    this.currentIndex = ((nextIndex % total) + total) % total;
    const clip = this.clips[this.currentIndex];

    this.videoStageEl.classList.add('is-switching');
    setTimeout(() => this.videoStageEl.classList.remove('is-switching'), 220);

    this._renderClipMeta(clip, this.currentIndex);
    this.transcript.renderClip(clip);
    this.player.loadClip(clip, autoPlay);
  }

  _renderClipMeta(clip, index) {
    this.hudChannelEl.textContent = clip.channel_name;
    this.hudLevelEl.textContent = clip.level || 'JP';
    this.hudCounterEl.textContent = `${index + 1} / ${this.clips.length}`;
    this.clipTitleEl.textContent = clip.title;
    this.clipDurEl.textContent = `${Math.round(clip.duration_sec)} dtk`;
    this.progressFillEl.style.width = '0%';

    if (clip.channel_avatar_url) {
      this.railAvatarImg.src = clip.channel_avatar_url;
      this.srcAvatar.src = clip.channel_avatar_url;
    } else {
      this.railAvatarImg.src = './icons/icon.svg';
      this.srcAvatar.src = './icons/icon.svg';
    }
  }

  _openSourceSheet() {
    const clip = this.clips[this.currentIndex];
    if (!clip) return;
    this.player.pauseForLookup();
    this.srcChannel.textContent = `${clip.channel_name} • Level ${clip.level || 'JP'}`;
    this.srcTitle.textContent = clip.title;
    this.srcMeta.textContent = `Potongan klip ${formatTime(clip.start_sec)} – ${formatTime(clip.end_sec)} (${Math.round(clip.duration_sec)} detik) diputar langsung dari YouTube IFrame resmi.`;
    this.srcYtLink.href = `https://youtu.be/${clip.youtube_video_id}?t=${Math.floor(clip.start_sec)}`;
    this.sourceModal.classList.remove('hidden');
  }

  _closeSourceSheet() {
    this.sourceModal.classList.add('hidden');
    this.player.resumeAfterLookup();
  }

  _flashPlayFeedback(isNowPlaying) {
    this.centerFeedbackEl.innerHTML = isNowPlaying
      ? '<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>'
      : '<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
    this.centerFeedbackEl.classList.add('show');
    clearTimeout(this._feedbackTimer);
    this._feedbackTimer = setTimeout(() => this.centerFeedbackEl.classList.remove('show'), 450);
  }

  _bindControls() {
    this.btnStart.addEventListener('click', () => this._dismissStartOverlay());

    this.btnPrev.addEventListener('click', () => {
      if (!this.hasStarted) this._dismissStartOverlay();
      this.goToClip(this.currentIndex - 1, true);
    });

    this.btnNext.addEventListener('click', () => {
      if (!this.hasStarted) this._dismissStartOverlay();
      this.goToClip(this.currentIndex + 1, true);
    });

    this.btnNextInline.addEventListener('click', () => {
      if (!this.hasStarted) this._dismissStartOverlay();
      this.goToClip(this.currentIndex + 1, true);
    });

    this.btnPlayPause.addEventListener('click', () => {
      if (!this.hasStarted) {
        this._dismissStartOverlay();
        return;
      }
      const playing = this.player.togglePlay();
      this._flashPlayFeedback(playing);
    });

    this.btnMute.addEventListener('click', () => {
      const muted = this.player.toggleMute();
      this.showToast(muted ? 'Suara dimatikan' : 'Suara dinyalakan');
    });

    this.btnSource.addEventListener('click', () => this._openSourceSheet());
    this.srcClose.addEventListener('click', () => this._closeSourceSheet());
    this.sourceModal.addEventListener('click', (ev) => {
      if (ev.target === this.sourceModal) this._closeSourceSheet();
    });
  }

  _bindSwipeGestures() {
    // 1. Video overlay handles crisp vertical swipe + single tap play/pause
    let startY = 0;
    let startX = 0;
    let tracking = false;

    const onDown = (clientX, clientY) => {
      startX = clientX;
      startY = clientY;
      tracking = true;
    };

    const onUp = (clientX, clientY) => {
      if (!tracking) return;
      tracking = false;
      const dy = clientY - startY;
      const dx = clientX - startX;

      if (Math.abs(dy) >= 45 && Math.abs(dy) > Math.abs(dx)) {
        if (!this.hasStarted) this._dismissStartOverlay();
        if (dy < 0) {
          this.goToClip(this.currentIndex + 1, true);
        } else {
          this.goToClip(this.currentIndex - 1, true);
        }
        return;
      }

      if (Math.abs(dy) < 14 && Math.abs(dx) < 14) {
        if (!this.hasStarted) {
          this._dismissStartOverlay();
          return;
        }
        const playing = this.player.togglePlay();
        this._flashPlayFeedback(playing);
      }
    };

    this.gestureLayerEl.addEventListener(
      'touchstart',
      (ev) => {
        if (ev.touches.length === 1) onDown(ev.touches[0].clientX, ev.touches[0].clientY);
      },
      { passive: true }
    );
    this.gestureLayerEl.addEventListener(
      'touchend',
      (ev) => {
        if (ev.changedTouches.length === 1) onUp(ev.changedTouches[0].clientX, ev.changedTouches[0].clientY);
      },
      { passive: true }
    );
    this.gestureLayerEl.addEventListener('mousedown', (ev) => onDown(ev.clientX, ev.clientY));
    this.gestureLayerEl.addEventListener('mouseup', (ev) => onUp(ev.clientX, ev.clientY));

    // 2. Overscroll swipe on transcript viewport boundaries (TikTok-like pull to switch)
    let listTouchY = 0;
    let atTopAtStart = false;
    let atBottomAtStart = false;

    this.transcriptViewportEl.addEventListener(
      'touchstart',
      (ev) => {
        if (ev.touches.length !== 1 || this.popover.isOpen) return;
        listTouchY = ev.touches[0].clientY;
        const el = this.transcriptViewportEl;
        atTopAtStart = el.scrollTop <= 2;
        atBottomAtStart = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
      },
      { passive: true }
    );

    this.transcriptViewportEl.addEventListener(
      'touchend',
      (ev) => {
        if (ev.changedTouches.length !== 1 || this.popover.isOpen) return;
        const dy = ev.changedTouches[0].clientY - listTouchY;
        if (atBottomAtStart && dy <= -85) {
          this.goToClip(this.currentIndex + 1, true);
        } else if (atTopAtStart && dy >= 85) {
          this.goToClip(this.currentIndex - 1, true);
        }
      },
      { passive: true }
    );
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        this.popover.close();
        if (!this.sourceModal.classList.contains('hidden')) this._closeSourceSheet();
        return;
      }
      if (!this.hasStarted) return;
      if (ev.key === 'ArrowDown' || ev.key === 'j') {
        ev.preventDefault();
        this.goToClip(this.currentIndex + 1, true);
      } else if (ev.key === 'ArrowUp' || ev.key === 'k') {
        ev.preventDefault();
        this.goToClip(this.currentIndex - 1, true);
      } else if (ev.key === ' ') {
        ev.preventDefault();
        const playing = this.player.togglePlay();
        this._flashPlayFeedback(playing);
      } else if (ev.key.toLowerCase() === 'm') {
        this.player.toggleMute();
      }
    });
  }

  showToast(message) {
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.add('hidden'), 2200);
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Non-fatal in preview environments
      });
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new GravityShortsApp();
  app.boot();
});
