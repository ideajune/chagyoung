/**
 * SanSaAudioEngine — 4개 구역(마당·차경루, 실내, 연화지, 소원등 정원) 위치 기반 배경음 엔진
 * - assets/audio/ 의 구역별 실제 녹음 음원을 캐릭터 위치에 따라 부드럽게 크로스페이드합니다.
 * - 음원은 등전력 크로스페이드 루프로 이음매 없이 반복되며, 구역 간 음량은 자동 보정됩니다.
 * - 전용 음원이 없는 구역은 기본 합성음(여울물·산바람·산새)으로 채워집니다.
 *   (실내는 마당 음원을 먹먹하게 깐 '창호 너머 바깥 소리'를 사용)
 */

import {
  MURYANGSUJEON_CONFIG,
  YEONHWAJI_CONFIG,
  WISH_GARDEN_CONFIG
} from '../config/worldConfig.js';

export const AUDIO_ZONE_META = {
  courtyard: {
    id: 'courtyard',
    icon: '🏞️',
    label: '마당 · 차경루',
    desc: '숲을 스치는 바람과 산새 소리'
  },
  indoor: {
    id: 'indoor',
    icon: '🏯',
    label: '청풍명월 실내',
    desc: '창호 너머 은은하게 들리는 바깥 숲소리'
  },
  yeonhwaji: {
    id: 'yeonhwaji',
    icon: '💧',
    label: '연화지 · 청풍교',
    desc: '맑게 흐르는 시냇물 소리'
  },
  wishGarden: {
    id: 'wishGarden',
    icon: '🏮',
    label: '소원등 정원',
    desc: '여름밤 풀벌레 소리'
  }
};

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export class SanSaAudioEngine {
  constructor({ onBellStrike, onZoneChange } = {}) {
    this.onBellStrike = onBellStrike || null;
    this.onZoneChange = onZoneChange || null;

    this.ctx = null;
    this.isPlaying = true;
    this.bellLevel = 0.50;
    this.waterLevel = 0.50;
    this.windLevel = 0.50;
    this.ambienceLevel = 0.55;

    this.waterGain = null;
    this.windGain = null;
    this.masterGain = null;
    this.useNativeZoneAudio =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    this.nativeZoneAudio = null;
    this.nativeZoneAudioSrc = '';
    this.nativeAudioStarted = false;
    this._mediaSessionBound = false;
    this._visibilityHandler = null;
    this.autoBellTimer = null;
    this.birdSongTimer = null;

    // 4개 구역 실시간 가중치 및 활성 구역 상태 (유지)
    this.zoneWeights = {
      courtyard: 1.0,
      indoor: 0.0,
      yeonhwaji: 0.0,
      wishGarden: 0.0
    };
    this.activeZone = 'courtyard';
    this._lastPosX = null;
    this._lastPosZ = null;

    // 구역별 실제 녹음 음원 (출처·라이선스: ASSETS_LICENSE.md 참고)
    // 지정된 구역은 위치 기반으로 부드럽게 크로스페이드되며, null인 구역은 기본 합성음을 사용합니다.
    this.zoneAudioUrls = {
      courtyard: 'assets/audio/courtyard-forest-birds.mp3',
      indoor: null,
      yeonhwaji: 'assets/audio/yeonhwaji-stream.mp3',
      wishGarden: 'assets/audio/wishgarden-night-insects.mp3'
    };
    // 구역별 상대 믹스 레벨 (음원 간 체감 음량 균형)
    this.zoneMixLevels = {
      courtyard: 0.9,
      indoor: 0.9,
      yeonhwaji: 0.85,
      wishGarden: 0.8
    };
    // 실내 전용 음원이 없을 때: 마당 음원을 저역 통과 필터로 먹먹하게 깔아 '창호 너머 바깥 소리'로 사용
    this.indoorBleedLevel = 0.38;
    this.indoorBleedCutoffHz = 900;
    this.loopCrossfadeSec = 4.0;
    // 음원 파일은 약 -25 dBFS RMS로 사전 정규화되어 있으며, 런타임에서 미세 보정만 수행
    this.targetRms = 0.056;

    this.realZoneGains = {};
    this.realZoneBuses = {};
    this.realZoneTrims = {};
    this.realZoneLoopers = {};
    this.indoorBleedGain = null;
    this._customCoverage = 0;
    this.realZoneLoaded = {
      courtyard: false,
      indoor: false,
      yeonhwaji: false,
      wishGarden: false
    };
    this._realAudioLoadStarted = false;

    // 처마끝 풍경종 클릭 시 재생되는 실제 풍경음 음원 (출처·라이선스: ASSETS_LICENSE.md 참고)
    this.bellAudioUrl = 'assets/audio/wind-bell.mp3';
    this.bellRepeatIntervalSec = 60;
    this.bellPlayFraction = 1.0;
    this.bellDefaultDurationSec = 4.2;
    this.bellRepeatTimer = null;
    this.needsGestureUnlock = false;

    this.bellLoopAudio = null;
    this.bellOnceAudio = null;

    if (this.bellAudioUrl) {
      this.initExternalBellAudio(this.bellAudioUrl);
    }
  }

  /**
   * 구역별 음원 파일을 교체/연결할 때 사용합니다.
   * @param {'courtyard'|'indoor'|'yeonhwaji'|'wishGarden'} zoneId
   * @param {string|null} url
   */
  setZoneAudioUrl(zoneId, url) {
    if (!(zoneId in this.zoneWeights)) return;
    this.zoneAudioUrls[zoneId] = url || null;
    this.realZoneLoaded[zoneId] = false;
    this.stopZoneLooper(zoneId);

    if (url && this.ctx) {
      this.loadZoneAudioTrack(zoneId, url);
    } else {
      this.updateContinuousVolumes();
    }
  }

  async loadAllZoneAudioTracks() {
    if (this.useNativeZoneAudio) return;
    if (this._realAudioLoadStarted || !this.ctx) return;
    this._realAudioLoadStarted = true;

    const entries = Object.entries(this.zoneAudioUrls).filter(([, url]) => Boolean(url));
    if (entries.length === 0) return;

    await Promise.allSettled(
      entries.map(([zoneId, url]) => this.loadZoneAudioTrack(zoneId, url))
    );
  }

  /**
   * 음원의 RMS/피크를 분석해 구역 간 체감 음량을 맞추는 보정 배율을 계산합니다.
   */
  computeLoudnessTrim(audioBuf, mixLevel) {
    const step = Math.max(1, Math.floor(audioBuf.sampleRate / 4000));
    let sumSq = 0;
    let count = 0;
    let peak = 0;
    for (let ch = 0; ch < audioBuf.numberOfChannels; ch++) {
      const data = audioBuf.getChannelData(ch);
      for (let i = 0; i < data.length; i += step) {
        const v = data[i];
        sumSq += v * v;
        count++;
        const a = Math.abs(v);
        if (a > peak) peak = a;
      }
    }
    const rms = Math.sqrt(sumSq / Math.max(1, count));
    if (!(rms > 1e-5)) return 1;
    let trim = this.targetRms / rms;
    // 슬라이더 최대(1.0)에서도 클리핑되지 않도록 피크 기준 상한 적용
    const maxByPeak = 0.98 / (0.9 * mixLevel * Math.max(peak, 1e-3));
    trim = Math.min(trim, maxByPeak);
    return Math.max(0.25, Math.min(4.0, trim));
  }

  /**
   * 구역 전용 버스(bus) → 구역 게인 → 마스터 순으로 연결합니다.
   * 마당 음원은 추가로 저역 통과 필터를 거쳐 실내 '먹먹한 바깥 소리' 게인에도 연결됩니다.
   */
  ensureZoneChain(zoneId) {
    let bus = this.realZoneBuses[zoneId];
    if (bus) return bus;

    const gainNode = this.ctx.createGain();
    gainNode.gain.value = 0;
    gainNode.connect(this.masterGain);
    this.realZoneGains[zoneId] = gainNode;

    bus = this.ctx.createGain();
    bus.gain.value = 1;
    bus.connect(gainNode);
    this.realZoneBuses[zoneId] = bus;

    if (zoneId === 'courtyard') {
      const muffle = this.ctx.createBiquadFilter();
      muffle.type = 'lowpass';
      muffle.frequency.value = this.indoorBleedCutoffHz;
      muffle.Q.value = 0.5;
      this.indoorBleedGain = this.ctx.createGain();
      this.indoorBleedGain.gain.value = 0;
      bus.connect(muffle);
      muffle.connect(this.indoorBleedGain);
      this.indoorBleedGain.connect(this.masterGain);
    }
    return bus;
  }

  /**
   * 녹음 음원을 이음매 없이 반복 재생합니다.
   * 각 회차의 끝부분과 다음 회차의 시작부분을 등전력(equal-power) 커브로 겹쳐
   * 루프 지점에서 '툭' 끊기거나 튀는 소리가 나지 않게 합니다.
   */
  startZoneLooper(zoneId, audioBuf) {
    this.stopZoneLooper(zoneId);
    const bus = this.ensureZoneChain(zoneId);

    // MP3 인코더 패딩(앞뒤 무음) 구간을 건너뛴 실제 재생 구간
    const headTrim = Math.min(0.06, audioBuf.duration * 0.01);
    const segStart = headTrim;
    const segLen = Math.max(1, audioBuf.duration - headTrim * 2);
    const xfade = Math.min(this.loopCrossfadeSec, segLen * 0.25);

    const curveLen = 128;
    const fadeIn = new Float32Array(curveLen);
    const fadeOut = new Float32Array(curveLen);
    for (let i = 0; i < curveLen; i++) {
      const t = i / (curveLen - 1);
      fadeIn[i] = Math.sin(t * Math.PI * 0.5);
      fadeOut[i] = Math.cos(t * Math.PI * 0.5);
    }

    const looper = { sources: new Set(), nextStart: 0, stopped: false };
    this.realZoneLoopers[zoneId] = looper;

    const scheduleIteration = (isFirst) => {
      if (looper.stopped || !this.ctx) return;
      const t0 = Math.max(looper.nextStart, this.ctx.currentTime + 0.05);
      const tEnd = t0 + segLen;

      const src = this.ctx.createBufferSource();
      src.buffer = audioBuf;
      const env = this.ctx.createGain();
      src.connect(env);
      env.connect(bus);

      if (isFirst) {
        env.gain.setValueAtTime(1, t0);
      } else {
        env.gain.setValueAtTime(0, t0);
        env.gain.setValueCurveAtTime(fadeIn, t0, xfade);
      }
      env.gain.setValueAtTime(1, tEnd - xfade);
      env.gain.setValueCurveAtTime(fadeOut, tEnd - xfade, xfade);

      src.start(t0, segStart, segLen);
      src.stop(tEnd + 0.05);
      looper.sources.add(src);
      looper.nextStart = tEnd - xfade;

      // 현재 회차가 끝날 때 다음-다음 회차를 예약 → 항상 1회차 이상 앞서 예약된 상태 유지
      // (백그라운드 탭의 타이머 지연에도 끊기지 않도록 setTimeout 대신 오디오 onended 사용)
      src.onended = () => {
        looper.sources.delete(src);
        try {
          env.disconnect();
        } catch {}
        scheduleIteration(false);
      };
    };

    scheduleIteration(true);
    scheduleIteration(false);
  }

  stopZoneLooper(zoneId) {
    const looper = this.realZoneLoopers[zoneId];
    if (!looper) return;
    looper.stopped = true;
    looper.sources.forEach((src) => {
      src.onended = null;
      try {
        src.stop();
      } catch {}
    });
    looper.sources.clear();
    delete this.realZoneLoopers[zoneId];
  }

  async loadZoneAudioTrack(zoneId, url) {
    if (!this.ctx || !url) return;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const arrayBuf = await res.arrayBuffer();
      const audioBuf = await this.ctx.decodeAudioData(arrayBuf);
      // 로드 도중 다른 음원으로 교체된 경우 무시
      if (this.zoneAudioUrls[zoneId] !== url) return;

      this.realZoneTrims[zoneId] = this.computeLoudnessTrim(
        audioBuf,
        this.zoneMixLevels[zoneId] ?? 0.9
      );
      this.startZoneLooper(zoneId, audioBuf);
      this.realZoneLoaded[zoneId] = true;
      this.updateContinuousVolumes(0.8);
    } catch (err) {
      this.realZoneLoaded[zoneId] = false;
      console.warn(`[SanSaAudioEngine] '${zoneId}' 음원 로드 실패:`, err);
    }
  }

  /**
   * 캐릭터의 월드 좌표 (x, z)를 받아 4개 공간의 가중치(0~1)를 계산합니다.
   */
  computeZoneWeights(x, z) {
    // 1. 실내 (청풍명월 본전 내부)
    const hall = MURYANGSUJEON_CONFIG.interior;
    const dxHall = Math.max(hall.minX - x, 0, x - hall.maxX);
    const dzHall = Math.max(hall.minZ - z, 0, z - hall.maxZ);
    const distHall = Math.hypot(dxHall, dzHall);
    const wIndoor = 1.0 - smoothstep(0.0, 2.2, distHall);

    // 2. 연화지 (동쪽 연못 · 청풍교)
    const yw = YEONHWAJI_CONFIG;
    const dYeon = Math.hypot((x - yw.cx) / yw.rx, (z - yw.cz) / yw.rz);
    const wYeonhwaji = 1.0 - smoothstep(1.3, 2.55, dYeon);

    // 3. 소원등 정원 (서쪽 소원정 · 아치 정원)
    const wg = WISH_GARDEN_CONFIG;
    const dGarden = Math.hypot((x - wg.cx) / 7.5, (z - wg.cz) / 7.5);
    const wWishGarden = 1.0 - smoothstep(1.2, 2.45, dGarden);

    // 4. 마당 및 차경루 (기본 야외 공간)
    const maxSpecial = Math.max(wIndoor, wYeonhwaji, wWishGarden);
    const wCourtyard = clamp01(1.0 - maxSpecial);

    return {
      courtyard: wCourtyard,
      indoor: wIndoor,
      yeonhwaji: wYeonhwaji,
      wishGarden: wWishGarden
    };
  }

  /**
   * 렌더 루프에서 플레이어 좌표 (x, z)를 전달받아 4개 구역 상태와 음향 볼륨을 갱신합니다.
   */
  updateListenerPosition(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;

    if (
      this._lastPosX !== null &&
      Math.abs(x - this._lastPosX) < 0.08 &&
      Math.abs(z - this._lastPosZ) < 0.08
    ) {
      return;
    }
    this._lastPosX = x;
    this._lastPosZ = z;

    const weights = this.computeZoneWeights(x, z);
    this.zoneWeights = weights;

    let nextZone = 'courtyard';
    if (weights.indoor >= 0.48) {
      nextZone = 'indoor';
    } else if (weights.yeonhwaji >= 0.45 && weights.yeonhwaji >= weights.wishGarden) {
      nextZone = 'yeonhwaji';
    } else if (weights.wishGarden >= 0.45) {
      nextZone = 'wishGarden';
    }

    if (nextZone !== this.activeZone) {
      this.activeZone = nextZone;
      this.onZoneChange?.(AUDIO_ZONE_META[nextZone], { ...weights });
      this.syncNativeZoneTrack();
      this.updateMediaSessionMetadata();
    }

    this.updateContinuousVolumes(0.65);
  }

  getActiveZoneMeta() {
    return AUDIO_ZONE_META[this.activeZone] || AUDIO_ZONE_META.courtyard;
  }

  initExternalBellAudio(url) {
    this.bellAudioUrl = url;
    this.bellLoopAudio = null;

    this.bellOnceAudio = new Audio(url);
    this.bellOnceAudio.loop = false;
    this.bellOnceAudio.preload = 'auto';
    this.bellOnceAudio.volume = clamp01(Math.max(0.25, this.bellLevel));
  }

  getNativeUrlForZone(zoneId) {
    return this.zoneAudioUrls[zoneId] || this.zoneAudioUrls.courtyard || null;
  }

  getNativeVolumeForZone(zoneId) {
    if (!this.isPlaying) return 0;
    const sliderScale =
      zoneId === 'yeonhwaji'
        ? this.waterLevel
        : zoneId === 'courtyard' || zoneId === 'indoor'
          ? this.windLevel
          : this.ambienceLevel;
    const indoorScale = zoneId === 'indoor' ? this.indoorBleedLevel : 1.0;
    const mix = this.zoneMixLevels[zoneId] ?? 0.9;
    return clamp01(sliderScale * mix * indoorScale);
  }

  initNativeZoneAudio() {
    if (!this.useNativeZoneAudio || this.nativeZoneAudio) return;
    const url = this.getNativeUrlForZone(this.activeZone);
    if (!url) return;

    const audioEl = document.createElement('audio');
    audioEl.setAttribute('playsinline', '');
    audioEl.playsInline = true;
    audioEl.loop = true;
    audioEl.preload = 'auto';
    audioEl.src = url;
    audioEl.volume = this.getNativeVolumeForZone(this.activeZone);
    audioEl.addEventListener('play', () => {
      this.nativeAudioStarted = true;
      this.updateMediaSessionState('playing');
    });
    audioEl.addEventListener('pause', () => {
      if (!this.isPlaying) {
        this.updateMediaSessionState('paused');
      }
    });
    this.nativeZoneAudio = audioEl;
    this.nativeZoneAudioSrc = url;
  }

  playNativeZoneAudio() {
    if (!this.useNativeZoneAudio || !this.isPlaying) return;
    this.initNativeZoneAudio();
    if (!this.nativeZoneAudio) return;

    const targetUrl = this.getNativeUrlForZone(this.activeZone);
    if (targetUrl && this.nativeZoneAudioSrc !== targetUrl) {
      this.nativeZoneAudio.src = targetUrl;
      this.nativeZoneAudioSrc = targetUrl;
    }
    this.nativeZoneAudio.volume = this.getNativeVolumeForZone(this.activeZone);

    if (this.nativeZoneAudio.paused) {
      const p = this.nativeZoneAudio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          this.nativeAudioStarted = true;
          this.needsGestureUnlock = false;
          this.updateMediaSessionState('playing');
        }).catch(() => {
          this.needsGestureUnlock = true;
        });
      }
    }
  }

  pauseNativeZoneAudio() {
    if (!this.nativeZoneAudio) return;
    try {
      this.nativeZoneAudio.pause();
    } catch {}
    this.updateMediaSessionState('paused');
  }

  syncNativeZoneTrack() {
    if (!this.useNativeZoneAudio || !this.nativeZoneAudio) return;
    const nextUrl = this.getNativeUrlForZone(this.activeZone);
    if (!nextUrl) return;

    this.nativeZoneAudio.volume = this.getNativeVolumeForZone(this.activeZone);
    if (this.nativeZoneAudioSrc !== nextUrl) {
      const shouldResume = this.isPlaying && !this.nativeZoneAudio.paused;
      this.nativeZoneAudio.src = nextUrl;
      this.nativeZoneAudioSrc = nextUrl;
      if (shouldResume) {
        this.nativeZoneAudio.play().catch(() => {});
      }
    }
  }

  initContext() {
    if (this.useNativeZoneAudio) {
      this.initNativeZoneAudio();
      this.setupMediaSession();
      this.bindAudioLifecycleRecovery();
      return;
    }
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.85;
    this.masterGain.connect(this.ctx.destination);

    this.setupMediaSession();
    this.bindAudioLifecycleRecovery();

    this.setupContinuousStreams();
    this.loadAllZoneAudioTracks();
  }

  setupMediaSession() {
    if (this._mediaSessionBound || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    this._mediaSessionBound = true;
    this.updateMediaSessionMetadata();
    this.updateMediaSessionState(this.isPlaying ? 'playing' : 'paused');

    const safeAction = (action, handler) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // 일부 브라우저 미지원 액션 무시
      }
    };

    safeAction('play', () => {
      if (!this.isPlaying) {
        this.toggle();
      } else if (this.useNativeZoneAudio) {
        this.playNativeZoneAudio();
      } else {
        this.ctx?.resume().catch(() => {});
      }
    });
    safeAction('pause', () => {
      if (this.isPlaying) {
        this.toggle();
      }
    });
    safeAction('stop', () => {
      if (this.isPlaying) {
        this.toggle();
      }
    });
  }

  updateMediaSessionMetadata() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') {
      return;
    }
    try {
      const zone = this.getActiveZoneMeta();
      const artworkUrl =
        typeof window !== 'undefined' && window.location?.href
          ? new URL('assets/og/og-chakyeong.jpg', window.location.href).href
          : 'assets/og/og-chakyeong.jpg';
      navigator.mediaSession.metadata = new MediaMetadata({
        title: '청풍명월 차경루',
        artist: `${zone.label} · ${zone.desc}`,
        album: '차경(借景) 3D 산사 자연음',
        artwork: [{ src: artworkUrl, sizes: '1200x630', type: 'image/jpeg' }]
      });
    } catch {
      // ignore
    }
  }

  updateMediaSessionState(state) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state;
    } catch {
      // ignore
    }
  }

  bindAudioLifecycleRecovery() {
    if (this.ctx) {
      this.ctx.addEventListener('statechange', () => {
        if (!this.isPlaying || !this.ctx) return;
        if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
          this.ctx.resume().catch(() => {});
        }
      });
    }

    if (typeof document !== 'undefined' && !this._visibilityHandler) {
      this._visibilityHandler = () => {
        if (!this.isPlaying) return;
        if (this.useNativeZoneAudio) {
          if (document.visibilityState === 'visible' && this.nativeZoneAudio?.paused) {
            this.playNativeZoneAudio();
          }
          return;
        }
        if (this.ctx && (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted')) {
          this.ctx.resume().catch(() => {});
        }
      };
      document.addEventListener('visibilitychange', this._visibilityHandler);
    }
  }

  createNoiseBuffer(seconds = 4, type = 'pink') {
    const bufferSize = this.ctx.sampleRate * seconds;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const output = buffer.getChannelData(0);

    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    let lastOut = 0.0;

    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      if (type === 'brown') {
        output[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = output[i];
        output[i] *= 2.8;
      } else {
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        output[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
        output[i] *= 0.08;
        b6 = white * 0.115926;
      }
    }
    return buffer;
  }

  setupContinuousStreams() {
    const brownNoise = this.ctx.createBufferSource();
    brownNoise.buffer = this.createNoiseBuffer(5, 'brown');
    brownNoise.loop = true;

    const waterBand = this.ctx.createBiquadFilter();
    waterBand.type = 'bandpass';
    waterBand.frequency.value = 540;
    waterBand.Q.value = 0.75;

    const waterHigh = this.ctx.createBiquadFilter();
    waterHigh.type = 'lowpass';
    waterHigh.frequency.value = 1750;

    const waterLfo = this.ctx.createOscillator();
    waterLfo.frequency.value = 0.32;
    const waterLfoGain = this.ctx.createGain();
    waterLfoGain.gain.value = 190;
    waterLfo.connect(waterLfoGain);
    waterLfoGain.connect(waterBand.frequency);
    waterLfo.start();

    this.waterGain = this.ctx.createGain();
    this.waterGain.gain.value = 0;

    brownNoise.connect(waterBand);
    waterBand.connect(waterHigh);
    waterHigh.connect(this.waterGain);
    this.waterGain.connect(this.masterGain);
    brownNoise.start();

    const pinkNoise = this.ctx.createBufferSource();
    pinkNoise.buffer = this.createNoiseBuffer(6, 'pink');
    pinkNoise.loop = true;

    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 250;
    windFilter.Q.value = 2.5;

    const windLfo = this.ctx.createOscillator();
    windLfo.frequency.value = 0.12;
    const windLfoGain = this.ctx.createGain();
    windLfoGain.gain.value = 115;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windFilter.frequency);
    windLfo.start();

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;

    pinkNoise.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    pinkNoise.start();
  }

  playMountainBirdCall() {
    if (!this.isPlaying || !this.ctx || this.ctx.state !== 'running') return;
    // 현재 위치가 실제 녹음 음원(또는 실내 먹먹한 바깥 소리)으로 채워져 있으면 합성 산새 소리를 생략
    if (this.realZoneLoaded[this.activeZone] || this._customCoverage >= 0.5) return;

    const ambientLevel = Math.max(this.windLevel, this.waterLevel, 0.35);
    if (ambientLevel <= 0.02) return;

    const now = this.ctx.currentTime + 0.05;
    const callGroupGain = this.ctx.createGain();
    callGroupGain.gain.value = Math.min(0.28, ambientLevel * 0.38);

    let outputNode = callGroupGain;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = (Math.random() - 0.5) * 1.3;
      callGroupGain.connect(panner);
      outputNode = panner;
    }

    const delay = this.ctx.createDelay(1.0);
    delay.delayTime.value = 0.24 + Math.random() * 0.12;
    const echoFilter = this.ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    echoFilter.frequency.value = 2600;
    const echoGain = this.ctx.createGain();
    echoGain.gain.value = 0.26;

    outputNode.connect(this.masterGain);
    outputNode.connect(delay);
    delay.connect(echoFilter);
    echoFilter.connect(echoGain);
    echoGain.connect(this.masterGain);

    const scheduleNote = (
      startOffset,
      dur,
      fStart,
      fMid,
      fEnd,
      peakAmp = 0.22,
      vibratoHz = 0,
      vibratoDepth = 0
    ) => {
      const t0 = now + startOffset;
      const t1 = t0 + dur;

      const osc = this.ctx.createOscillator();
      const harmOsc = this.ctx.createOscillator();
      const harmGain = this.ctx.createGain();
      const noteGain = this.ctx.createGain();

      osc.type = 'sine';
      harmOsc.type = 'sine';
      harmGain.gain.value = 0.14;

      osc.frequency.setValueAtTime(fStart, t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(200, fMid), t0 + dur * 0.48);
      osc.frequency.exponentialRampToValueAtTime(Math.max(200, fEnd), t1);

      harmOsc.frequency.setValueAtTime(fStart * 2, t0);
      harmOsc.frequency.exponentialRampToValueAtTime(Math.max(400, fMid * 2), t0 + dur * 0.48);
      harmOsc.frequency.exponentialRampToValueAtTime(Math.max(400, fEnd * 2), t1);

      if (vibratoHz > 0 && vibratoDepth > 0) {
        const vib = this.ctx.createOscillator();
        const vibGain = this.ctx.createGain();
        vib.frequency.value = vibratoHz;
        vibGain.gain.value = vibratoDepth;
        vib.connect(vibGain);
        vibGain.connect(osc.frequency);
        vib.start(t0);
        vib.stop(t1 + 0.02);
      }

      noteGain.gain.setValueAtTime(0.0001, t0);
      noteGain.gain.linearRampToValueAtTime(peakAmp, t0 + Math.min(0.028, dur * 0.28));
      noteGain.gain.exponentialRampToValueAtTime(0.0001, t1);

      osc.connect(noteGain);
      harmOsc.connect(harmGain);
      harmGain.connect(noteGain);
      noteGain.connect(callGroupGain);

      osc.start(t0);
      harmOsc.start(t0);
      osc.stop(t1 + 0.02);
      harmOsc.stop(t1 + 0.02);
    };

    const speciesRoll = Math.random();
    if (speciesRoll < 0.45) {
      const baseF = 2450 + Math.random() * 420;
      const syllables = 2 + Math.floor(Math.random() * 2);
      let cursor = 0;
      for (let i = 0; i < syllables; i++) {
        scheduleNote(cursor, 0.11, baseF * 0.92, baseF * 1.18, baseF * 1.04, 0.20);
        scheduleNote(cursor + 0.13, 0.14, baseF * 1.15, baseF * 0.88, baseF * 0.82, 0.17);
        cursor += 0.31 + Math.random() * 0.05;
      }
    } else if (speciesRoll < 0.80) {
      const baseF = 2150 + Math.random() * 360;
      scheduleNote(0.0, 0.34, baseF * 0.96, baseF * 1.02, baseF * 1.05, 0.16, 12, 18);
      scheduleNote(0.40, 0.14, baseF * 1.28, baseF * 1.42, baseF * 1.12, 0.21, 28, 45);
      scheduleNote(0.57, 0.16, baseF * 1.18, baseF * 1.35, baseF * 0.98, 0.19, 26, 40);
      if (Math.random() > 0.35) {
        scheduleNote(0.76, 0.18, baseF * 1.24, baseF * 1.06, baseF * 0.92, 0.16, 22, 30);
      }
    } else {
      const hiF = 655 + (Math.random() - 0.5) * 30;
      const loF = hiF * 0.80;
      scheduleNote(0.0, 0.16, hiF * 0.97, hiF * 1.02, hiF, 0.14);
      scheduleNote(0.26, 0.28, loF * 1.01, loF, loF * 0.98, 0.12);
      if (Math.random() > 0.45) {
        scheduleNote(1.15, 0.16, hiF * 0.97, hiF * 1.02, hiF, 0.11);
        scheduleNote(1.41, 0.28, loF * 1.01, loF, loF * 0.98, 0.095);
      }
    }
  }

  scheduleNextBirdSong(initialDelayMs = null) {
    if (this.birdSongTimer) {
      clearTimeout(this.birdSongTimer);
      this.birdSongTimer = null;
    }
    if (!this.isPlaying) return;

    const delayMs =
      initialDelayMs !== null
        ? initialDelayMs
        : Math.round((13 + Math.random() * 14) * 1000);

    this.birdSongTimer = setTimeout(() => {
      if (this.isPlaying) {
        this.playMountainBirdCall();
      }
      this.scheduleNextBirdSong();
    }, delayMs);
  }

  stopBirdSongCycle() {
    if (this.birdSongTimer) {
      clearTimeout(this.birdSongTimer);
      this.birdSongTimer = null;
    }
  }

  startBellRepeatCycle() {
    this.stopBellRepeatCycle();

    const triggerBell = () => {
      if (this.bellLoopAudio) {
        this.bellLoopAudio.currentTime = 0;
        this.bellLoopAudio.volume = clamp01(this.bellLevel);
        this.bellLoopAudio
          .play()
          .then(() => {
            this.needsGestureUnlock = false;
            this.onBellStrike?.();
          })
          .catch(() => {
            this.needsGestureUnlock = true;
          });
      } else {
        this.onBellStrike?.();
      }
    };

    triggerBell();

    this.bellRepeatTimer = setInterval(() => {
      if (!this.isPlaying) return;
      triggerBell();
    }, this.bellRepeatIntervalSec * 1000);
  }

  stopBellRepeatCycle() {
    if (this.bellRepeatTimer) {
      clearInterval(this.bellRepeatTimer);
      this.bellRepeatTimer = null;
    }
    this.bellLoopAudio?.pause();
  }

  startDefaultPlayback() {
    this.isPlaying = true;
    try {
      this.initContext();
      if (this.useNativeZoneAudio) {
        this.playNativeZoneAudio();
      } else if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {
          this.needsGestureUnlock = true;
        });
      }
      this.updateContinuousVolumes();
      this.startBellRepeatCycle();
      this.scheduleNextBirdSong(4500);
    } catch {
      this.needsGestureUnlock = true;
    }

    const gestureEvents = ['pointerdown', 'touchstart', 'keydown', 'click'];
    const removeGestureListeners = () => {
      gestureEvents.forEach((evt) => {
        window.removeEventListener(evt, unlockOnFirstGesture);
      });
    };

    const unlockOnFirstGesture = () => {
      if (!this.isPlaying) return;
      this.initContext();
      if (this.useNativeZoneAudio) {
        this.playNativeZoneAudio();
      } else if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this.updateContinuousVolumes();
      if (!this.birdSongTimer) {
        this.scheduleNextBirdSong(3200);
      }
      if (
        this.needsGestureUnlock ||
        (this.bellLoopAudio &&
          this.bellLoopAudio.paused &&
          this.bellLoopAudio.currentTime === 0 &&
          !this.bellRepeatTimer)
      ) {
        this.needsGestureUnlock = false;
        if (!this.bellRepeatTimer) {
          this.startBellRepeatCycle();
        } else if (this.bellLoopAudio && this.bellLoopAudio.currentTime < 2.0) {
          this.bellLoopAudio.play().catch(() => {});
        }
      }
      const audioReady = this.useNativeZoneAudio
        ? this.nativeAudioStarted && this.nativeZoneAudio && !this.nativeZoneAudio.paused
        : this.ctx && this.ctx.state === 'running';
      if (audioReady && !this.needsGestureUnlock) {
        removeGestureListeners();
      }
    };

    gestureEvents.forEach((evt) => {
      window.addEventListener(evt, unlockOnFirstGesture, { passive: true });
    });
  }

  toggle() {
    this.initContext();
    if (!this.useNativeZoneAudio && this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.isPlaying = !this.isPlaying;
    this.updateContinuousVolumes();

    if (this.isPlaying) {
      this.bellOnceAudio?.pause();
      if (this.useNativeZoneAudio) {
        this.playNativeZoneAudio();
      } else {
        this.updateMediaSessionState('playing');
      }
      this.startBellRepeatCycle();
      this.scheduleNextBirdSong(3500);
    } else {
      if (this.useNativeZoneAudio) {
        this.pauseNativeZoneAudio();
      } else {
        this.updateMediaSessionState('paused');
      }
      this.stopBellRepeatCycle();
      this.stopBirdSongCycle();
      this.bellOnceAudio?.pause();
      if (this.autoBellTimer) {
        clearTimeout(this.autoBellTimer);
        this.autoBellTimer = null;
      }
    }
    return this.isPlaying;
  }

  updateContinuousVolumes(timeConstant = 0.5) {
    if (this.bellLoopAudio) {
      this.bellLoopAudio.volume = clamp01(this.bellLevel);
    }
    if (this.bellOnceAudio) {
      this.bellOnceAudio.volume = clamp01(Math.max(0.25, this.bellLevel));
    }
    if (this.useNativeZoneAudio && this.nativeZoneAudio) {
      this.nativeZoneAudio.volume = this.getNativeVolumeForZone(this.activeZone);
    }

    if (!this.ctx || !this.waterGain || !this.windGain) return;
    const now = this.ctx.currentTime;

    if (!this.isPlaying) {
      Object.values(this.realZoneGains).forEach((g) => g.gain.setTargetAtTime(0, now, 0.4));
      this.waterGain.gain.setTargetAtTime(0, now, 0.4);
      this.windGain.gain.setTargetAtTime(0, now, 0.4);
      return;
    }

    const w = this.zoneWeights;
    let customCoverage = 0;

    // 실제 녹음 음원이 로드된 구역만 위치 가중치대로 부드럽게 크로스페이드 재생
    ['courtyard', 'indoor', 'yeonhwaji', 'wishGarden'].forEach((zoneId) => {
      const gainNode = this.realZoneGains[zoneId];
      if (!gainNode || !this.realZoneLoaded[zoneId]) return;
      const weight = w[zoneId] || 0;
      customCoverage += weight;
      const sliderScale =
        zoneId === 'yeonhwaji'
          ? this.waterLevel
          : zoneId === 'courtyard'
            ? this.windLevel
            : this.ambienceLevel;
      const trim = this.realZoneTrims[zoneId] ?? 1;
      const mix = this.zoneMixLevels[zoneId] ?? 0.9;
      gainNode.gain.setTargetAtTime(sliderScale * 0.90 * mix * trim * weight, now, timeConstant);
    });

    // 실내 전용 음원이 없으면 마당 음원을 먹먹하게(저역 통과) 깔아 '창호 너머 바깥 소리'로 채움
    if (this.indoorBleedGain) {
      const useBleed = this.realZoneLoaded.courtyard && !this.realZoneLoaded.indoor;
      const wIndoor = useBleed ? w.indoor || 0 : 0;
      if (useBleed) customCoverage += wIndoor;
      const trim = this.realZoneTrims.courtyard ?? 1;
      const mix = this.zoneMixLevels.courtyard ?? 0.9;
      this.indoorBleedGain.gain.setTargetAtTime(
        this.windLevel * 0.90 * mix * trim * this.indoorBleedLevel * wIndoor,
        now,
        timeConstant
      );
    }
    this._customCoverage = customCoverage;

    // 실제 음원이 없는 구역은 기존 합성 여울물·산바람 음향으로 채움
    const defaultMix = clamp01(1.0 - customCoverage);
    this.waterGain.gain.setTargetAtTime(this.waterLevel * 0.24 * defaultMix, now, timeConstant);
    this.windGain.gain.setTargetAtTime(this.windLevel * 0.28 * defaultMix, now, timeConstant);
  }

  scheduleNextAutoBell() {
    if (this.autoBellTimer) clearTimeout(this.autoBellTimer);
    if (!this.isPlaying) return;

    const intervalMs = this.bellRepeatIntervalSec * 1000;
    this.autoBellTimer = setTimeout(() => {
      if (this.isPlaying && this.bellLevel > 0.02) {
        this.onBellStrike?.();
      }
      this.scheduleNextAutoBell();
    }, intervalMs);
  }

  strikeWindBell(intensity = 0.85) {
    const vol = clamp01(Math.max(0.25, intensity * Math.max(0.45, this.bellLevel)));

    if (!this.bellOnceAudio) {
      return;
    }

    try {
      this.bellOnceAudio.pause();
      this.bellOnceAudio.currentTime = 0;
      this.bellOnceAudio.volume = vol;
      this.bellOnceAudio
        .play()
        .catch((err) => console.warn('Bell audio play blocked:', err));
    } catch (err) {
      console.warn('Error playing bell audio:', err);
    }
  }
}
