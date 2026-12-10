/**
 * Anchored instant Japanese-Indonesian dictionary popover (Gravity Moments UX).
 */

const POS_LABELS = {
  noun: { label: 'KATA BENDA', bg: 'rgba(52, 211, 153, 0.22)', color: '#6ee7b7' },
  verb: { label: 'KATA KERJA', bg: 'rgba(248, 113, 113, 0.24)', color: '#fca5a5' },
  adj: { label: 'KATA SIFAT', bg: 'rgba(96, 165, 250, 0.24)', color: '#93c5fd' },
  adverb: { label: 'KATA KETERANGAN', bg: 'rgba(45, 212, 191, 0.22)', color: '#5eead4' },
  particle: { label: 'PARTIKEL', bg: 'rgba(167, 139, 250, 0.26)', color: '#c4b5fd' },
  aux: { label: 'KATA BANTU', bg: 'rgba(216, 180, 254, 0.22)', color: '#e9d5ff' },
  conj: { label: 'KONJUNGSI', bg: 'rgba(251, 191, 36, 0.22)', color: '#fde047' },
  interjection: { label: 'EKSPRESI', bg: 'rgba(244, 114, 182, 0.24)', color: '#f9a8d4' },
};

export class DictionaryPopover {
  constructor(shellEl, callbacks = {}) {
    this.shellEl = shellEl;
    this.callbacks = callbacks;

    this.backdropEl = document.getElementById('popover-backdrop');
    this.popoverEl = document.getElementById('dict-popover');
    this.caretEl = document.getElementById('pop-caret');
    this.wordEl = document.getElementById('pop-word');
    this.romajiEl = document.getElementById('pop-romaji');
    this.posEl = document.getElementById('pop-pos');
    this.lemmaEl = document.getElementById('pop-lemma');
    this.defEl = document.getElementById('pop-definition');
    this.glossEl = document.getElementById('pop-gloss-context');
    this.audioBtn = document.getElementById('pop-audio-btn');
    this.closeBtn = document.getElementById('pop-close-btn');

    this.isOpen = false;
    this.currentToken = null;

    this.backdropEl.addEventListener('click', () => this.close());
    this.closeBtn.addEventListener('click', () => this.close());
    this.audioBtn.addEventListener('click', () => this.speakCurrent());
  }

  open(token, anchorEl) {
    this.currentToken = token;
    this.isOpen = true;

    // Render surface + furigana cleanly
    this.wordEl.innerHTML = '';
    if (token.reading) {
      const ruby = document.createElement('ruby');
      ruby.appendChild(document.createTextNode(token.surface));
      const rt = document.createElement('rt');
      rt.textContent = token.reading;
      ruby.appendChild(rt);
      this.wordEl.appendChild(ruby);
    } else {
      this.wordEl.textContent = token.surface;
    }

    this.romajiEl.textContent = token.romaji || '';

    const posMeta = POS_LABELS[token.pos] || POS_LABELS.noun;
    this.posEl.textContent = posMeta.label;
    this.posEl.style.background = posMeta.bg;
    this.posEl.style.color = posMeta.color;

    if (token.lemma && token.lemma !== token.surface) {
      this.lemmaEl.textContent = `Bentuk dasar: ${token.lemma}`;
      this.lemmaEl.classList.remove('hidden');
    } else {
      this.lemmaEl.classList.add('hidden');
    }

    this.defEl.textContent = token.definition_id || token.gloss_id || '-';
    this.glossEl.textContent = token.gloss_id ? `Arti di kalimat ini: "${token.gloss_id}"` : '';

    // Hide audio button if speechSynthesis is completely unsupported
    const hasTts = typeof window !== 'undefined' && 'speechSynthesis' in window;
    this.audioBtn.classList.toggle('hidden', !hasTts);

    this.backdropEl.classList.remove('hidden');
    this.popoverEl.classList.remove('hidden', 'is-above');

    this._positionNear(anchorEl);
    this.callbacks.onOpen?.(token);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.currentToken = null;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.backdropEl.classList.add('hidden');
    this.popoverEl.classList.add('hidden');
    this.callbacks.onClose?.();
  }

  speakCurrent() {
    if (!this.currentToken || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(this.currentToken.reading || this.currentToken.surface);
    utter.lang = 'ja-JP';
    utter.rate = 0.88;
    this.audioBtn.classList.add('is-playing');
    utter.onend = () => this.audioBtn.classList.remove('is-playing');
    utter.onerror = () => this.audioBtn.classList.remove('is-playing');
    window.speechSynthesis.speak(utter);
  }

  _positionNear(anchorEl) {
    const shellRect = this.shellEl.getBoundingClientRect();
    const anchorRect = anchorEl.getBoundingClientRect();
    const popRect = this.popoverEl.getBoundingClientRect();

    const margin = 12;
    const caretGap = 14;
    const anchorCenterX = anchorRect.left - shellRect.left + anchorRect.width / 2;
    const anchorTop = anchorRect.top - shellRect.top;
    const anchorBottom = anchorRect.bottom - shellRect.top;

    // Horizontal positioning clamped strictly inside the mobile shell
    let left = anchorCenterX - popRect.width / 2;
    left = Math.max(margin, Math.min(shellRect.width - popRect.width - margin, left));

    // Vertical positioning: prefer below word (leaving room for inline gloss), flip above if cramped
    const spaceBelow = shellRect.height - anchorBottom - margin;
    const needed = popRect.height + caretGap + 14;
    let top;
    if (spaceBelow >= needed) {
      top = anchorBottom + caretGap + 10;
      this.popoverEl.classList.remove('is-above');
    } else {
      top = Math.max(margin + 40, anchorTop - popRect.height - caretGap);
      this.popoverEl.classList.add('is-above');
    }

    this.popoverEl.style.left = `${Math.round(left)}px`;
    this.popoverEl.style.top = `${Math.round(top)}px`;

    // Point caret straight at the tapped word center
    const caretLeft = Math.max(20, Math.min(popRect.width - 28, anchorCenterX - left - 6));
    this.caretEl.style.left = `${Math.round(caretLeft)}px`;
  }
}
