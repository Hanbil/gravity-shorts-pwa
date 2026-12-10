/**
 * YouTube IFrame Player API wrapper tailored for 30-60s Gravity-style virtual clips.
 */

let ytApiPromise = null;

function loadYouTubeApi() {
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve) => {
    if (window.YT && window.YT.Player) {
      resolve(window.YT);
      return;
    }
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prev === 'function') prev();
      resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    document.head.appendChild(script);
  });
  return ytApiPromise;
}

export class ClipPlayer {
  constructor(mountId, callbacks = {}) {
    this.mountId = mountId;
    this.callbacks = callbacks;
    this.player = null;
    this.isReady = false;
    this.isPlaying = false;
    this.isMuted = false;
    this.currentClip = null;
    this.loadedVideoId = null;
    this.rafId = null;
    this.endTriggered = false;
    this.loadTimestamp = 0;
    this.wasPlayingBeforeLookup = false;
    this.bufferTimer = null;
    this.pendingAction = null;
  }

  async init(initialClip) {
    this.currentClip = initialClip;
    const YT = await loadYouTubeApi();
    const playerVars = {
      playsinline: 1,
      controls: 0,
      rel: 0,
      modestbranding: 1,
      iv_load_policy: 3,
      disablekb: 1,
      fs: 0,
      cc_load_policy: 0,
      start: Math.floor(initialClip.start_sec),
      end: Math.ceil(initialClip.end_sec),
    };
    if (window.location.protocol.startsWith('http')) {
      playerVars.origin = window.location.origin;
    }

    this.player = new YT.Player(this.mountId, {
      videoId: initialClip.youtube_video_id,
      playerVars,
      events: {
        onReady: () => {
          this.isReady = true;
          this.loadedVideoId = initialClip.youtube_video_id;
          this.callbacks.onReady?.();
          if (this.pendingAction) {
            const fn = this.pendingAction;
            this.pendingAction = null;
            fn();
          }
        },
        onStateChange: (ev) => this._handleStateChange(ev.data),
        onError: (ev) => {
          this._clearBufferTimer();
          this.callbacks.onBuffering?.(false);
          this.callbacks.onError?.(ev.data, this.currentClip);
        },
      },
    });
  }

  loadClip(clip, autoPlay = true) {
    this.currentClip = clip;
    this.endTriggered = false;
    this.loadTimestamp = performance.now();
    this.callbacks.onTimeUpdate?.(clip.start_sec, 0);

    const exec = () => {
      if (!this.player) return;
      if (this.loadedVideoId === clip.youtube_video_id) {
        this.player.seekTo(clip.start_sec, true);
        if (autoPlay) this.player.playVideo();
        return;
      }
      this.loadedVideoId = clip.youtube_video_id;
      const args = {
        videoId: clip.youtube_video_id,
        startSeconds: clip.start_sec,
        endSeconds: Math.ceil(clip.end_sec),
      };
      if (autoPlay) {
        this.player.loadVideoById(args);
      } else {
        this.player.cueVideoById(args);
      }
    };

    if (!this.isReady) {
      this.pendingAction = exec;
      return;
    }
    exec();
  }

  play() {
    if (!this.isReady || !this.player) {
      this.pendingAction = () => this.play();
      return;
    }
    if (this.currentClip) {
      const now = this._safeCurrentTime();
      if (now < this.currentClip.start_sec - 0.5 || now >= this.currentClip.end_sec - 0.2) {
        this.player.seekTo(this.currentClip.start_sec, true);
      }
    }
    this.endTriggered = false;
    this.player.playVideo();
  }

  pause() {
    if (this.isReady && this.player) {
      this.player.pauseVideo();
    }
  }

  togglePlay() {
    if (this.isPlaying) {
      this.pause();
      return false;
    }
    this.play();
    return true;
  }

  toggleMute() {
    if (!this.isReady || !this.player) return this.isMuted;
    if (this.player.isMuted()) {
      this.player.unMute();
      this.isMuted = false;
    } else {
      this.player.mute();
      this.isMuted = true;
    }
    this.callbacks.onMuteChange?.(this.isMuted);
    return this.isMuted;
  }

  seekTo(seconds, autoPlay = true) {
    if (!this.isReady || !this.player || !this.currentClip) return;
    const clamped = Math.max(this.currentClip.start_sec, Math.min(this.currentClip.end_sec - 0.2, seconds));
    this.endTriggered = false;
    this.player.seekTo(clamped, true);
    const prog = (clamped - this.currentClip.start_sec) / Math.max(this.currentClip.duration_sec, 0.1);
    this.callbacks.onTimeUpdate?.(clamped, Math.max(0, Math.min(1, prog)));
    if (autoPlay) this.player.playVideo();
  }

  pauseForLookup() {
    this.wasPlayingBeforeLookup = this.isPlaying;
    if (this.isPlaying) {
      this.pause();
    }
  }

  resumeAfterLookup() {
    if (this.wasPlayingBeforeLookup) {
      this.wasPlayingBeforeLookup = false;
      this.play();
    }
  }

  _safeCurrentTime() {
    try {
      return typeof this.player?.getCurrentTime === 'function' ? this.player.getCurrentTime() : 0;
    } catch {
      return 0;
    }
  }

  _handleStateChange(state) {
    const YTState = window.YT?.PlayerState;
    if (!YTState) return;

    if (state === YTState.BUFFERING) {
      this._clearBufferTimer();
      this.bufferTimer = setTimeout(() => this.callbacks.onBuffering?.(true), 420);
      return;
    }

    this._clearBufferTimer();
    this.callbacks.onBuffering?.(false);

    if (state === YTState.PLAYING) {
      this.isPlaying = true;
      this.callbacks.onPlayStateChange?.(true);
      this._startTickLoop();
    } else if (state === YTState.PAUSED || state === YTState.CUED) {
      this.isPlaying = false;
      this.callbacks.onPlayStateChange?.(false);
      this._stopTickLoop();
    } else if (state === YTState.ENDED) {
      this.isPlaying = false;
      this.callbacks.onPlayStateChange?.(false);
      this._stopTickLoop();
      if (!this.endTriggered && performance.now() - this.loadTimestamp > 1500) {
        this.endTriggered = true;
        this.callbacks.onClipEnd?.();
      }
    }
  }

  _clearBufferTimer() {
    if (this.bufferTimer) {
      clearTimeout(this.bufferTimer);
      this.bufferTimer = null;
    }
  }

  _startTickLoop() {
    this._stopTickLoop();
    const tick = () => {
      if (!this.isPlaying || !this.currentClip) return;
      const t = this._safeCurrentTime();
      const { start_sec, end_sec } = this.currentClip;
      const elapsedSinceLoad = performance.now() - this.loadTimestamp;

      // Ignore stale timestamps during initial video switch
      if (elapsedSinceLoad > 900 || (t >= start_sec - 1 && t <= end_sec + 1)) {
        const dur = Math.max(end_sec - start_sec, 0.1);
        const progress = Math.max(0, Math.min(1, (t - start_sec) / dur));
        this.callbacks.onTimeUpdate?.(t, progress);

        if (!this.endTriggered && elapsedSinceLoad > 1500 && t >= end_sec - 0.1) {
          this.endTriggered = true;
          this.isPlaying = false;
          this._stopTickLoop();
          this.callbacks.onClipEnd?.();
          return;
        }
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _stopTickLoop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
