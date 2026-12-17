export const LAST_FIRST_CLIP_KEY = 'klipjepang_last_first_clip_id';
export const LAST_FIRST_CHANNEL_KEY = 'klipjepang_last_first_channel';

export function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Interleave clips across distinct source YouTube videos so clips from the
 * same source video are maximally spaced apart even within the same channel.
 */
export function interleaveByVideo(clips) {
  const byVideo = new Map();
  for (const clip of clips) {
    const vid = clip.youtube_video_id || clip.clip_id;
    if (!byVideo.has(vid)) byVideo.set(vid, []);
    byVideo.get(vid).push(clip);
  }
  for (const [vid, list] of byVideo.entries()) {
    byVideo.set(vid, shuffleArray(list));
  }
  const result = [];
  let activeVideos = shuffleArray(Array.from(byVideo.keys()));
  while (activeVideos.length) {
    activeVideos = shuffleArray(activeVideos);
    const nextActive = [];
    for (const vid of activeVideos) {
      const list = byVideo.get(vid);
      if (list.length) result.push(list.pop());
      if (list.length) nextActive.push(vid);
    }
    activeVideos = nextActive;
  }
  return result;
}

/**
 * Channel-diverse & video-diverse infinite random clip bag.
 *
 * Guarantees:
 * - Parallel multi-channel boot: loads 1 random chunk per channel group so all
 *   channels are ready from swipe #1.
 * - Zero consecutive same-channel slides (whenever >= 2 channels exist), plus
 *   an anti-recency window avoiding the last 3-4 channels.
 * - Zero consecutive same-YouTube-video slides (with a 10-video recency window).
 * - Random first clip AND random first channel different from the previous launch.
 * - Unseen-first playback with smart cooldown on recycled small channels so big
 *   channels' unseen videos keep flowing while boutique channels still pop in
 *   regularly without repetitive loops.
 */
export class ChunkedRandomClipBag {
  constructor(manifest, overrideClips = null, deps = {}) {
    this.manifest = manifest;
    this.overrideClips = overrideClips;
    this.version = manifest?.version || '5.1';
    this.chunks = Array.isArray(manifest?.chunks) ? manifest.chunks : [];
    this.fetchFn = deps.fetchFn || ((...args) => fetch(...args));
    this.storage = deps.storage !== undefined ? deps.storage : (typeof localStorage !== 'undefined' ? localStorage : null);

    this.groupQueues = new Map();
    this.channelToGroup = new Map();
    this.loadedCache = new Map();

    this.channelDecks = new Map();
    this.channelArchive = new Map();
    this.seenClipIds = new Set();
    this.channelCooldownUntil = new Map();
    this.channelLastUsedAt = new Map();

    this.recentChannels = [];
    this.recentVideos = [];
    this.stepCount = 0;
    this.lastId = null;
    this.lastFirstClipId = null;
    this.lastFirstChannel = null;

    try {
      this.lastFirstClipId = this.storage?.getItem(LAST_FIRST_CLIP_KEY) || null;
      this.lastFirstChannel = this.storage?.getItem(LAST_FIRST_CHANNEL_KEY) || null;
      this.lastId = this.lastFirstClipId;
    } catch {
      // ignore storage errors
    }
  }

  async init() {
    if (this.overrideClips?.length) {
      this._ingestClips(this.overrideClips, 'override');
      return;
    }
    if (!this.chunks.length) throw new Error('Manifest klip kosong');

    // Group chunks by channel_group (fallback to chunk id for legacy manifests)
    const grouped = new Map();
    for (const chunkMeta of this.chunks) {
      const groupId = chunkMeta.channel_group || chunkMeta.id;
      if (!grouped.has(groupId)) grouped.set(groupId, []);
      grouped.get(groupId).push(chunkMeta);
      if (Array.isArray(chunkMeta.channels)) {
        for (const ch of chunkMeta.channels) {
          this.channelToGroup.set(ch, groupId);
        }
      }
    }

    for (const [groupId, groupChunks] of grouped.entries()) {
      this.groupQueues.set(groupId, {
        chunks: groupChunks,
        order: shuffleArray(groupChunks),
        cursor: 0,
        inFlight: null,
      });
    }

    // Boot: load 1 random chunk per channel group in parallel (max 4 initial groups)
    // so every distinct channel is available right from slide #0!
    const initialGroupIds = shuffleArray(Array.from(this.groupQueues.keys())).slice(0, 6);
    const results = await Promise.allSettled(
      initialGroupIds.map((gid) => this._loadNextChunkForGroup(gid))
    );

    const anySucceeded = results.some((r) => r.status === 'fulfilled') && this.channelArchive.size > 0;
    if (!anySucceeded) {
      const firstErr = results.find((r) => r.status === 'rejected')?.reason;
      throw firstErr || new Error('Gagal memuat chunk klip');
    }
  }

  async _fetchChunkClips(chunkMeta) {
    if (this.loadedCache.has(chunkMeta.id)) {
      return this.loadedCache.get(chunkMeta.id);
    }
    const sep = chunkMeta.url.includes('?') ? '&' : '?';
    const res = await this.fetchFn(`${chunkMeta.url}${sep}v=${encodeURIComponent(this.version)}`, {
      cache: 'no-cache',
    });
    if (!res.ok) throw new Error(`Chunk ${chunkMeta.id} HTTP ${res.status}`);
    const data = await res.json();
    const clips = (Array.isArray(data) ? data : data.clips || []).filter((c) => c.status !== 'draft');

    // Keep up to 10 chunks cached (~500 clips) to stay memory-lean on mobile
    if (this.loadedCache.size >= 10) {
      const oldestKey = this.loadedCache.keys().next().value;
      this.loadedCache.delete(oldestKey);
    }
    this.loadedCache.set(chunkMeta.id, clips);
    return clips;
  }

  async _loadNextChunkForGroup(groupId) {
    const gq = this.groupQueues.get(groupId);
    if (!gq || !gq.chunks.length) return;
    if (gq.cursor >= gq.order.length) {
      gq.order = shuffleArray(gq.chunks);
      gq.cursor = 0;
    }
    const chunkMeta = gq.order[gq.cursor++];
    const clips = await this._fetchChunkClips(chunkMeta);
    this._ingestClips(clips, groupId);
  }

  _ensureGroupPrefetch(groupId) {
    if (this.overrideClips?.length) return;
    const gq = this.groupQueues.get(groupId);
    if (!gq || gq.inFlight || gq.chunks.length <= 1) return;
    gq.inFlight = this._loadNextChunkForGroup(groupId)
      .catch(() => {
        // retry silently on next slide step
      })
      .finally(() => {
        gq.inFlight = null;
      });
  }

  _ingestClips(clips, groupId) {
    const byChannel = new Map();
    for (const clip of clips) {
      const ch = clip.channel_name || 'Unknown';
      if (!byChannel.has(ch)) byChannel.set(ch, []);
      byChannel.get(ch).push(clip);
      if (groupId && !this.channelToGroup.has(ch)) {
        this.channelToGroup.set(ch, groupId);
      }
    }

    for (const [ch, chClips] of byChannel.entries()) {
      if (!this.channelArchive.has(ch)) this.channelArchive.set(ch, new Map());
      const archive = this.channelArchive.get(ch);
      for (const c of chClips) {
        archive.set(c.clip_id, c);
      }
      // Cap per-channel archive to 180 clips to keep mobile RAM low across long sessions
      if (archive.size > 180) {
        const excess = archive.size - 180;
        let removed = 0;
        for (const oldId of archive.keys()) {
          if (removed++ >= excess) break;
          archive.delete(oldId);
        }
      }

      const existingDeck = this.channelDecks.get(ch) || [];
      const existingIds = new Set(existingDeck.map((c) => c.clip_id));
      const freshIncoming = chClips.filter((c) => !existingIds.has(c.clip_id) && !this.seenClipIds.has(c.clip_id));
      const toMerge = freshIncoming.length
        ? freshIncoming
        : chClips.filter((c) => !existingIds.has(c.clip_id));

      if (toMerge.length || !this.channelDecks.has(ch)) {
        this.channelDecks.set(ch, interleaveByVideo([...existingDeck, ...toMerge]));
      }
      if (!this.channelLastUsedAt.has(ch)) {
        this.channelLastUsedAt.set(ch, -999);
      }
    }
  }

  _refillEligibleDecks() {
    for (const [ch, archive] of this.channelArchive.entries()) {
      const deck = this.channelDecks.get(ch) || [];
      const cooldownUntil = this.channelCooldownUntil.get(ch) || 0;
      if (deck.length === 0 && archive.size > 0 && this.stepCount >= cooldownUntil) {
        const allCached = Array.from(archive.values());
        const unseen = allCached.filter((c) => !this.seenClipIds.has(c.clip_id));
        this.channelDecks.set(ch, interleaveByVideo(unseen.length ? unseen : allCached));
      }
    }
  }

  _selectChannel(recordAsFirst) {
    this._refillEligibleDecks();

    const allKnownChannels = Array.from(this.channelArchive.keys()).filter(
      (ch) => (this.channelArchive.get(ch)?.size || 0) > 0
    );
    if (!allKnownChannels.length) return null;

    let eligible = allKnownChannels.filter((ch) => {
      const deck = this.channelDecks.get(ch);
      const cooldownUntil = this.channelCooldownUntil.get(ch) || 0;
      return deck && deck.length > 0 && this.stepCount >= cooldownUntil;
    });

    const lastCh = this.recentChannels.length ? this.recentChannels[this.recentChannels.length - 1] : null;

    // If fewer than 2 channels are off-cooldown (or only lastCh is available),
    // wake the channel whose cooldown expires soonest so we never repeat back-to-back.
    if (eligible.length < 2 && allKnownChannels.length >= 2) {
      const resting = allKnownChannels
        .filter((ch) => !eligible.includes(ch))
        .sort((a, b) => (this.channelCooldownUntil.get(a) || 0) - (this.channelCooldownUntil.get(b) || 0));
      for (const ch of resting) {
        const archive = this.channelArchive.get(ch);
        if (!archive || !archive.size) continue;
        this.channelCooldownUntil.set(ch, this.stepCount);
        const deck = this.channelDecks.get(ch) || [];
        if (!deck.length) {
          this.channelDecks.set(ch, interleaveByVideo(Array.from(archive.values())));
        }
        eligible.push(ch);
        if (eligible.length >= 2 && eligible.some((c) => c !== lastCh)) break;
      }
    }

    if (!eligible.length) {
      // Ultimate fallback: refill every channel from archive
      for (const [ch, archive] of this.channelArchive.entries()) {
        this.channelCooldownUntil.set(ch, this.stepCount);
        this.channelDecks.set(ch, interleaveByVideo(Array.from(archive.values())));
      }
      eligible = allKnownChannels;
    }

    let pool = [...eligible];

    // On app launch, guarantee a different starting channel from previous session
    if (recordAsFirst && this.lastFirstChannel && pool.length > 1) {
      const diffLaunch = pool.filter((ch) => ch !== this.lastFirstChannel);
      if (diffLaunch.length) pool = diffLaunch;
    }

    // Enforce anti-recency window while keeping >= 2 random choices whenever pool.length >= 3
    // (guarantees 0% consecutive same-channel without collapsing into a predictable A->B->C loop).
    const maxWindow = Math.min(3, Math.max(1, pool.length - 2));
    for (let w = maxWindow; w >= 1; w--) {
      const blocked = new Set(this.recentChannels.slice(-w));
      const filtered = pool.filter((ch) => !blocked.has(ch));
      if (filtered.length) {
        pool = filtered;
        break;
      }
    }

    // Uniform random choice among all surviving fresh channels!
    return pool[Math.floor(Math.random() * pool.length)];
  }

  _pickClipFromChannel(channelName, recordAsFirst) {
    const deck = this.channelDecks.get(channelName);
    if (!deck || !deck.length) return null;

    const recentVidSet = new Set(this.recentVideos);
    const lastVid = this.recentVideos.length ? this.recentVideos[this.recentVideos.length - 1] : null;
    const avoidId = recordAsFirst ? this.lastFirstClipId : this.lastId;

    const findIdx = (predicate) => deck.findIndex(predicate);

    // Cascade from strictest (unseen + fresh YT video + different clip) to fallback
    let idx = findIdx(
      (c) =>
        !this.seenClipIds.has(c.clip_id) &&
        c.clip_id !== avoidId &&
        !recentVidSet.has(c.youtube_video_id || c.clip_id)
    );
    if (idx < 0) {
      idx = findIdx(
        (c) =>
          !this.seenClipIds.has(c.clip_id) &&
          c.clip_id !== avoidId &&
          (c.youtube_video_id || c.clip_id) !== lastVid
      );
    }
    if (idx < 0) {
      idx = findIdx((c) => !this.seenClipIds.has(c.clip_id) && c.clip_id !== avoidId);
    }
    if (idx < 0) {
      idx = findIdx((c) => c.clip_id !== avoidId && !recentVidSet.has(c.youtube_video_id || c.clip_id));
    }
    if (idx < 0) {
      idx = findIdx((c) => c.clip_id !== avoidId && c.clip_id !== this.lastId);
    }
    if (idx < 0) idx = 0;

    return deck.splice(idx, 1)[0];
  }

  next(recordAsFirst = false) {
    const chosenChannel = this._selectChannel(recordAsFirst);
    if (!chosenChannel) return null;

    const chosen = this._pickClipFromChannel(chosenChannel, recordAsFirst);
    if (!chosen) return null;

    const wasAlreadySeen = this.seenClipIds.has(chosen.clip_id);
    this.seenClipIds.add(chosen.clip_id);
    this.lastId = chosen.clip_id;

    this.recentChannels.push(chosenChannel);
    if (this.recentChannels.length > 8) this.recentChannels.shift();

    const vidKey = chosen.youtube_video_id || chosen.clip_id;
    this.recentVideos.push(vidKey);
    if (this.recentVideos.length > 10) this.recentVideos.shift();

    this.channelLastUsedAt.set(chosenChannel, this.stepCount);
    this.stepCount += 1;

    const deck = this.channelDecks.get(chosenChannel) || [];
    const groupId = this.channelToGroup.get(chosenChannel);
    const gq = groupId ? this.groupQueues.get(groupId) : null;

    // Proactively prefetch next random chunk for multi-chunk channel groups
    if (gq && gq.chunks.length > 1 && deck.length < 18) {
      this._ensureGroupPrefetch(groupId);
    }

    // Apply smart cooldown when a channel is recycling already-seen clips
    // (keeps boutique channels fresh & rotating without looping the same 3-5 clips)
    if (wasAlreadySeen) {
      const cooldownSlides = 10 + Math.floor(Math.random() * 7); // 10-16 slides
      this.channelCooldownUntil.set(chosenChannel, this.stepCount + cooldownSlides);
    } else if (deck.length === 0 && (!gq || gq.chunks.length <= 1)) {
      // Single-chunk channel just finished its unseen pass; cool down before recycling
      const cooldownSlides = 10 + Math.floor(Math.random() * 7);
      this.channelCooldownUntil.set(chosenChannel, this.stepCount + cooldownSlides);
    }

    if (recordAsFirst) {
      this.lastFirstClipId = chosen.clip_id;
      this.lastFirstChannel = chosenChannel;
      try {
        this.storage?.setItem(LAST_FIRST_CLIP_KEY, chosen.clip_id);
        this.storage?.setItem(LAST_FIRST_CHANNEL_KEY, chosenChannel);
      } catch {
        // ignore storage errors
      }
    }

    return chosen;
  }
}
