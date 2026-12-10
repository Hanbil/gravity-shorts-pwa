/**
 * Interactive split-screen Japanese transcript renderer with <ruby> furigana
 * and real-time Indonesian karaoke glosses.
 */

export function formatTime(sec) {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export class TranscriptView {
  constructor(viewportEl, listEl, subtitleOverlayEl, callbacks = {}) {
    this.viewportEl = viewportEl;
    this.listEl = listEl;
    this.subtitleOverlayEl = subtitleOverlayEl;
    this.callbacks = callbacks;

    this.clip = null;
    this.cardEls = [];
    this.tokenEntries = [];
    this.activeSentenceIdx = -1;
    this.activeTokenEl = null;
    this.selectedTokenEl = null;
    this.userScrollUntil = 0;

    const markManualScroll = () => {
      this.userScrollUntil = performance.now() + 4000;
    };
    this.viewportEl.addEventListener('touchstart', markManualScroll, { passive: true });
    this.viewportEl.addEventListener('wheel', markManualScroll, { passive: true });
  }

  renderClip(clip) {
    this.clip = clip;
    this.activeSentenceIdx = -1;
    this.activeTokenEl = null;
    this.selectedTokenEl = null;
    this.cardEls = [];
    this.tokenEntries = [];
    this.listEl.innerHTML = '';
    this.viewportEl.scrollTop = 0;

    const frag = document.createDocumentFragment();

    clip.sentences.forEach((sentence, sIdx) => {
      const card = document.createElement('article');
      card.className = 'sentence-card';
      card.dataset.sentenceIndex = String(sIdx);

      const tokensRow = document.createElement('div');
      tokensRow.className = 'ja-tokens-row';

      const sentenceTokens = [];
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
          this.callbacks.onTokenTap?.(token, btn);
        });

        tokensRow.appendChild(btn);
        sentenceTokens.push({ token, el: btn });
      });

      const translation = document.createElement('p');
      translation.className = 'sentence-translation';
      translation.textContent = sentence.translation_id;

      const meta = document.createElement('div');
      meta.className = 'sentence-meta';
      const ts = document.createElement('span');
      ts.textContent = `${formatTime(sentence.start)} – ${formatTime(sentence.end)}`;
      const hint = document.createElement('span');
      hint.className = 'sentence-tap-hint';
      hint.textContent = 'Ketuk kata untuk kamus';
      meta.append(ts, hint);

      card.append(tokensRow, translation, meta);

      card.addEventListener('click', () => {
        this.callbacks.onSentenceSeek?.(sentence);
      });

      frag.appendChild(card);
      this.cardEls.push(card);
      this.tokenEntries.push(sentenceTokens);
    });

    this.listEl.appendChild(frag);
    this.syncTime(clip.start_sec, true);
  }

  setSelectedToken(el) {
    if (this.selectedTokenEl) {
      this.selectedTokenEl.classList.remove('is-selected');
    }
    this.selectedTokenEl = el;
    if (el) {
      el.classList.add('is-selected');
    }
  }

  clearSelection() {
    this.setSelectedToken(null);
  }

  syncTime(currentTime, forceScroll = false) {
    if (!this.clip || !this.clip.sentences.length) return;

    let foundSentenceIdx = -1;
    for (let i = 0; i < this.clip.sentences.length; i++) {
      const s = this.clip.sentences[i];
      if (currentTime >= s.start - 0.12 && currentTime <= s.end + 0.12) {
        foundSentenceIdx = i;
        break;
      }
    }
    if (foundSentenceIdx === -1) {
      // Fallback to closest preceding sentence
      foundSentenceIdx = 0;
      for (let i = 0; i < this.clip.sentences.length; i++) {
        if (currentTime >= this.clip.sentences[i].start) {
          foundSentenceIdx = i;
        }
      }
    }

    if (foundSentenceIdx !== this.activeSentenceIdx) {
      if (this.activeSentenceIdx >= 0 && this.cardEls[this.activeSentenceIdx]) {
        this.cardEls[this.activeSentenceIdx].classList.remove('is-active');
      }
      this.activeSentenceIdx = foundSentenceIdx;
      const activeCard = this.cardEls[foundSentenceIdx];
      if (activeCard) {
        activeCard.classList.add('is-active');
        if (forceScroll || performance.now() > this.userScrollUntil) {
          const topTarget = Math.max(0, activeCard.offsetTop - 10);
          this.viewportEl.scrollTo({ top: topTarget, behavior: forceScroll ? 'auto' : 'smooth' });
        }
      }
      if (this.subtitleOverlayEl) {
        this.subtitleOverlayEl.textContent = this.clip.sentences[foundSentenceIdx].text_ja;
      }
    }

    // Highlight active spoken token (karaoke gloss)
    const entries = this.tokenEntries[foundSentenceIdx] || [];
    let matchedEl = null;
    for (let i = 0; i < entries.length; i++) {
      const { token, el } = entries[i];
      if (token.start != null && token.end != null && currentTime >= token.start - 0.05 && currentTime <= token.end + 0.08) {
        matchedEl = el;
        break;
      }
    }

    if (matchedEl !== this.activeTokenEl) {
      if (this.activeTokenEl) {
        this.activeTokenEl.classList.remove('is-speaking');
      }
      this.activeTokenEl = matchedEl;
      if (matchedEl) {
        matchedEl.classList.add('is-speaking');
      }
    }
  }
}
