import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Crop,
  Eye,
  EyeOff,
  Film,
  Gauge,
  Globe,
  Grid3x3,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Rewind,
  RotateCcw,
  RotateCw,
  Save,
  Scissors,
  ShieldCheck,
  Sliders,
  Sparkles,
  Square,
  Timer,
  Trash2,
  Type,
  Upload,
  Users,
  Volume2,
  Wand2,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  buildVideoFilterCss,
  FILTER_PRESETS,
  formatDurationClock,
  formatTransferSpeed,
  getCropAspectClass,
  getTextAnimationClass,
  STICKER_OPTIONS,
  TEXT_ANIMATION_OPTIONS,
} from '../lib/videoFilters';
import type { PublicUser, UploadProgressInfo, VideoItem } from '../types';
import { SoundLibrarySheet } from './SoundLibrarySheet';

interface UploadStudioProps {
  currentUser: PublicUser | null;
  maxDurationSec?: number;
  remixSource?: { video: VideoItem; mode: 'duet' | 'stitch' } | null;
  onClearRemixSource?: () => void;
  onClose?: () => void;
  onRequireAuth: () => void;
  onUploaded: (video: VideoItem) => void;
  onNotify?: (msg: string) => void;
}

interface EditorClip {
  id: string;
  file: File;
  url: string;
  durationSec: number;
  trimStart: number;
  trimEnd: number;
  label: string;
}

interface SavedLocalDraft {
  caption: string;
  soundTitle: string;
  category: string;
  filterPreset: string;
  brightness: number;
  contrast: number;
  saturation: number;
  rotationDeg: number;
  cropAspect: '9:16' | '1:1' | '4:5' | '16:9';
  speedRate: number;
  overlayText: string;
  textAnimation: 'none' | 'bounce' | 'pulse' | 'slide';
  stickerOverlay: string;
  subtitles: string;
  originalVolume: number;
  musicVolume: number;
  soundStartSec: number;
  country: string;
  language: string;
  visibility: 'public' | 'followers' | 'private';
  savedAt: number;
}

const LOCAL_DRAFT_KEY = 'aratraders_editor_draft_v1';

async function captureVideoFramePoster(
  file: File,
  seekTimeSec?: number
): Promise<{ blob: Blob | null; dataUrl: string | null; durationSec: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    const cleanup = () => URL.revokeObjectURL(url);

    video.onerror = () => {
      cleanup();
      resolve({ blob: null, dataUrl: null, durationSec: 0 });
    };

    video.onloadedmetadata = () => {
      const rawDur = Number.isFinite(video.duration) ? video.duration : 0;
      const durationSec = Math.round(rawDur);
      const targetTime =
        typeof seekTimeSec === 'number'
          ? Math.max(0, Math.min(Math.max(0, rawDur - 0.05), seekTimeSec))
          : Math.min(1, Math.max(0.1, (rawDur || 1) * 0.15));
      video.currentTime = Number.isFinite(targetTime) ? targetTime : 0;
      video.onseeked = () => {
        try {
          const canvas = document.createElement('canvas');
          const targetW = Math.min(720, video.videoWidth || 540);
          const ratio =
            video.videoWidth && video.videoHeight ? video.videoHeight / video.videoWidth : 16 / 9;
          canvas.width = targetW;
          canvas.height = Math.round(targetW * ratio);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            cleanup();
            resolve({ blob: null, dataUrl: null, durationSec });
            return;
          }
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
          canvas.toBlob(
            (blob) => {
              cleanup();
              resolve({ blob, dataUrl, durationSec });
            },
            'image/jpeg',
            0.82
          );
        } catch {
          cleanup();
          resolve({ blob: null, dataUrl: null, durationSec });
        }
      };
    };
  });
}

async function mergeEditorClipsToFile(clips: EditorClip[]): Promise<File> {
  if (clips.length === 1) return clips[0].file;

  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 1280;
  const ctx = canvas.getContext('2d');
  if (!ctx) return clips[0].file;

  const canvasStream = canvas.captureStream(30);
  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  try {
    audioCtx = new AudioContext();
    audioDest = audioCtx.createMediaStreamDestination();
    for (const track of audioDest.stream.getAudioTracks()) {
      canvasStream.addTrack(track);
    }
  } catch {
    audioCtx = null;
    audioDest = null;
  }

  const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
    ? 'video/webm;codecs=vp8,opus'
    : 'video/webm';
  const recorder = new MediaRecorder(canvasStream, { mimeType: mime, videoBitsPerSecond: 2_800_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  const mergedPromise = new Promise<File>((resolve, reject) => {
    recorder.onstop = () => {
      audioCtx?.close().catch(() => {});
      const blob = new Blob(chunks, { type: 'video/webm' });
      if (blob.size === 0) {
        reject(new Error('Could not merge video clips.'));
        return;
      }
      resolve(new File([blob], `aratraders-merged-${Date.now()}.webm`, { type: 'video/webm' }));
    };
    recorder.onerror = () => reject(new Error('Clip merge interrupted.'));
  });

  recorder.start(250);

  for (const clip of clips) {
    await new Promise<void>((resolveClip) => {
      const v = document.createElement('video');
      v.src = clip.url;
      v.playsInline = true;
      v.muted = !audioCtx;
      let rafId = 0;

      const finish = () => {
        window.cancelAnimationFrame(rafId);
        v.pause();
        resolveClip();
      };

      v.onerror = finish;
      v.onloadedmetadata = () => {
        const startAt = Math.max(0, clip.trimStart || 0);
        const endAt =
          clip.trimEnd && clip.trimEnd > startAt ? clip.trimEnd : v.duration || clip.durationSec || 5;
        v.currentTime = startAt;

        if (audioCtx && audioDest) {
          try {
            const srcNode = audioCtx.createMediaElementSource(v);
            srcNode.connect(audioDest);
          } catch {
            // fallback video-only
          }
        }

        const drawFrame = () => {
          if (v.ended || v.currentTime >= endAt) {
            finish();
            return;
          }
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          const scale = Math.max(
            canvas.width / (v.videoWidth || 720),
            canvas.height / (v.videoHeight || 1280)
          );
          const w = (v.videoWidth || 720) * scale;
          const h = (v.videoHeight || 1280) * scale;
          ctx.drawImage(v, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
          rafId = window.requestAnimationFrame(drawFrame);
        };

        v.onended = finish;
        v.play()
          .then(() => {
            rafId = window.requestAnimationFrame(drawFrame);
          })
          .catch(finish);
      };
    });
  }

  recorder.stop();
  return mergedPromise;
}

export function UploadStudio({
  currentUser,
  maxDurationSec = 600,
  remixSource,
  onClearRemixSource,
  onClose,
  onRequireAuth,
  onUploaded,
  onNotify,
}: UploadStudioProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const editorVideoRef = useRef<HTMLVideoElement | null>(null);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const reverseRafRef = useRef<number | null>(null);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const idempotencyKeyRef = useRef<string>(
    `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
  );

  const [stage, setStage] = useState<'camera' | 'picker' | 'details'>('camera');
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Camera Hardware & Pro Controls
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [flashMode, setFlashMode] = useState<'off' | 'on' | 'auto'>('off');
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [exposureLevel, setExposureLevel] = useState<number>(0);
  const [resolution, setResolution] = useState<'480p' | '720p' | '1080p'>('720p');
  const [frameRate, setFrameRate] = useState<24 | 30 | 60>(30);
  const [showGrid, setShowGrid] = useState(false);
  const [proDrawerOpen, setProDrawerOpen] = useState(false);
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number; key: number } | null>(null);
  const [timerSec, setTimerSec] = useState<0 | 3 | 10>(0);
  const [countdown, setCountdown] = useState<number>(0);
  const [durationCap, setDurationCap] = useState<'15s' | '30s' | '60s' | '3m' | '10m' | 'photo'>(
    '60s'
  );
  const [recording, setRecording] = useState(false);
  const [recordPaused, setRecordPaused] = useState(false);
  const [recordedSeconds, setRecordedSeconds] = useState(0);
  const [sessionClips, setSessionClips] = useState<Array<{ file: File; durationSec: number }>>([]);
  const [showEffectsBar, setShowEffectsBar] = useState(false);
  const [soundSheetOpen, setSoundSheetOpen] = useState(false);

  // Dark Media Picker
  const [pickerTab, setPickerTab] = useState<'all' | 'videos' | 'photos'>('all');
  const [showFileSize, setShowFileSize] = useState(true);
  const [selectMultiple, setSelectMultiple] = useState(false);
  const [pickedFiles, setPickedFiles] = useState<Array<{ file: File; url: string }>>([]);
  const [selectedMultiIndices, setSelectedMultiIndices] = useState<number[]>([]);

  // Professional Editor State
  const [editorTab, setEditorTab] = useState<'post' | 'clips' | 'color' | 'audio' | 'text'>('post');
  const [clips, setClips] = useState<EditorClip[]>([]);
  const [activeClipIndex, setActiveClipIndex] = useState(0);
  const [mergingClips, setMergingClips] = useState(false);

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [posterBlob, setPosterBlob] = useState<Blob | null>(null);
  const [posterDataUrl, setPosterDataUrl] = useState<string | null>(null);
  const [coverSeekSec, setCoverSeekSec] = useState(0.5);
  const [durationSec, setDurationSec] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [reversePlayback, setReversePlayback] = useState(false);

  // Voice-Over
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [voiceOverBlob, setVoiceOverBlob] = useState<Blob | null>(null);
  const [voiceOverUrl, setVoiceOverUrl] = useState<string | null>(null);

  // Saved Local Draft Recovery
  const [recoverableDraft, setRecoverableDraft] = useState<SavedLocalDraft | null>(null);

  // Metadata & Color / Audio / Text edits
  const [caption, setCaption] = useState(
    remixSource
      ? `${remixSource.mode === 'duet' ? '#duet' : '#stitch'} with @${remixSource.video.author.username} `
      : ''
  );
  const [soundTitle, setSoundTitle] = useState(remixSource ? remixSource.video.soundTitle : '');
  const [soundStartSec, setSoundStartSec] = useState(0);
  const [originalVolume, setOriginalVolume] = useState(100);
  const [musicVolume, setMusicVolume] = useState(70);
  const [category, setCategory] = useState('General');
  const [categories, setCategories] = useState<string[]>([
    'General',
    'Music',
    'Comedy',
    'Sports',
    'Education',
    'Tech',
  ]);
  const [filterPreset, setFilterPreset] = useState('normal');
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [cropAspect, setCropAspect] = useState<'9:16' | '1:1' | '4:5' | '16:9'>('9:16');
  const [speedRate, setSpeedRate] = useState(1);
  const [overlayText, setOverlayText] = useState('');
  const [textAnimation, setTextAnimation] = useState<'none' | 'bounce' | 'pulse' | 'slide'>('none');
  const [stickerOverlay, setStickerOverlay] = useState('');
  const [subtitles, setSubtitles] = useState('');
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);
  const [country, setCountry] = useState('');
  const [language, setLanguage] = useState('en');
  const [visibility, setVisibility] = useState<'public' | 'followers' | 'private'>('public');
  const [publishMode, setPublishMode] = useState<'published' | 'draft' | 'scheduled'>('published');
  const [scheduledDate, setScheduledDate] = useState('');
  const [allowComments, setAllowComments] = useState(true);
  const [allowDuet, setAllowDuet] = useState(true);
  const [allowStitch, setAllowStitch] = useState(true);
  const [allowDownload, setAllowDownload] = useState(true);

  const [maxVideoMb, setMaxVideoMb] = useState(100);
  const [effectiveMaxDurationSec, setEffectiveMaxDurationSec] = useState(maxDurationSec);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<
    'idle' | 'uploading' | 'processing' | 'publishing' | 'published' | 'failed' | 'cancelled'
  >('idle');
  const [uploadInfo, setUploadInfo] = useState<UploadProgressInfo | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [aiBusy, setAiBusy] = useState(false);
  const [safetyResult, setSafetyResult] = useState<{ safe: boolean; summary: string } | null>(null);

  // Load server limits & check recoverable local draft
  useEffect(() => {
    api
      .getHealth()
      .then((res) => {
        if (res.maxVideoMb) setMaxVideoMb(res.maxVideoMb);
        if (res.categories?.length) setCategories(res.categories);
        if (typeof res.maxVideoDurationSec === 'number' && res.maxVideoDurationSec >= 15) {
          setEffectiveMaxDurationSec(res.maxVideoDurationSec);
        }
      })
      .catch(() => {});

    try {
      const raw = localStorage.getItem(LOCAL_DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedLocalDraft;
        if (parsed && (parsed.caption || parsed.overlayText || parsed.subtitles || parsed.filterPreset !== 'normal')) {
          setRecoverableDraft(parsed);
        }
      }
    } catch {
      // ignore invalid draft json
    }
  }, []);

  // Auto-save editor metadata to localStorage so accidental navigation never loses edits
  useEffect(() => {
    if (stage !== 'details') return;
    const draft: SavedLocalDraft = {
      caption,
      soundTitle,
      category,
      filterPreset,
      brightness,
      contrast,
      saturation,
      rotationDeg,
      cropAspect,
      speedRate,
      overlayText,
      textAnimation,
      stickerOverlay,
      subtitles,
      originalVolume,
      musicVolume,
      soundStartSec,
      country,
      language,
      visibility,
      savedAt: Date.now(),
    };
    try {
      localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // ignore storage quota errors
    }
  }, [
    stage,
    caption,
    soundTitle,
    category,
    filterPreset,
    brightness,
    contrast,
    saturation,
    rotationDeg,
    cropAspect,
    speedRate,
    overlayText,
    textAnimation,
    stickerOverlay,
    subtitles,
    originalVolume,
    musicVolume,
    soundStartSec,
    country,
    language,
    visibility,
  ]);

  const restoreLocalDraft = () => {
    if (!recoverableDraft) return;
    setCaption(recoverableDraft.caption || '');
    setSoundTitle(recoverableDraft.soundTitle || '');
    setCategory(recoverableDraft.category || 'General');
    setFilterPreset(recoverableDraft.filterPreset || 'normal');
    setBrightness(recoverableDraft.brightness ?? 100);
    setContrast(recoverableDraft.contrast ?? 100);
    setSaturation(recoverableDraft.saturation ?? 100);
    setRotationDeg(recoverableDraft.rotationDeg ?? 0);
    setCropAspect(recoverableDraft.cropAspect || '9:16');
    setSpeedRate(recoverableDraft.speedRate ?? 1);
    setOverlayText(recoverableDraft.overlayText || '');
    setTextAnimation(recoverableDraft.textAnimation || 'none');
    setStickerOverlay(recoverableDraft.stickerOverlay || '');
    setSubtitles(recoverableDraft.subtitles || '');
    setOriginalVolume(recoverableDraft.originalVolume ?? 100);
    setMusicVolume(recoverableDraft.musicVolume ?? 70);
    setSoundStartSec(recoverableDraft.soundStartSec ?? 0);
    setCountry(recoverableDraft.country || '');
    setLanguage(recoverableDraft.language || 'en');
    setVisibility(recoverableDraft.visibility || 'public');
    setRecoverableDraft(null);
    onNotify?.('Restored your saved editing settings.');
  };

  const stopCamera = useCallback(() => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    setRecording(false);
    setRecordPaused(false);
  }, []);

  // Start / restart live camera stream when resolution, fps, or facingMode changes
  useEffect(() => {
    if (stage !== 'camera') {
      stopCamera();
      return;
    }
    let cancelled = false;
    setCameraError(null);
    const dims =
      resolution === '1080p'
        ? { width: 1080, height: 1920 }
        : resolution === '480p'
        ? { width: 480, height: 854 }
        : { width: 720, height: 1280 };

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera API is not supported on this browser or insecure connection. Tap Upload to pick a video from your gallery.'
      );
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode,
          width: { ideal: dims.width },
          height: { ideal: dims.height },
          frameRate: { ideal: frameRate },
        },
        audio: true,
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        cameraStreamRef.current = stream;
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const msg =
            err instanceof Error && err.name === 'NotAllowedError'
              ? 'Camera & microphone permissions were denied. Allow permissions in your browser settings or tap Upload to choose a video.'
              : 'Camera is unavailable on this device. Tap Upload to select a video from your gallery.';
          setCameraError(msg);
        }
      });

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [stage, facingMode, resolution, frameRate, stopCamera]);

  // Apply hardware zoom / exposure constraints when supported
  useEffect(() => {
    const track = cameraStreamRef.current?.getVideoTracks()[0];
    if (!track || !('applyConstraints' in track)) return;
    const caps =
      typeof track.getCapabilities === 'function'
        ? (track.getCapabilities() as Record<string, { min?: number; max?: number }>)
        : {};
    const advanced: Record<string, unknown> = {};
    if (caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number') {
      advanced.zoom = Math.max(caps.zoom.min, Math.min(caps.zoom.max, zoomLevel));
    }
    if (
      caps.exposureCompensation &&
      typeof caps.exposureCompensation.min === 'number' &&
      typeof caps.exposureCompensation.max === 'number'
    ) {
      advanced.exposureCompensation = Math.max(
        caps.exposureCompensation.min,
        Math.min(caps.exposureCompensation.max, exposureLevel)
      );
    }
    if (Object.keys(advanced).length > 0) {
      track.applyConstraints({ advanced: [advanced as MediaTrackConstraintSet] }).catch(() => {});
    }
  }, [zoomLevel, exposureLevel]);

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (voiceOverUrl) URL.revokeObjectURL(voiceOverUrl);
      pickedFiles.forEach((p) => URL.revokeObjectURL(p.url));
      if (reverseRafRef.current) window.cancelAnimationFrame(reverseRafRef.current);
    };
  }, []);

  // Sync preview video playback speed, volume, trim bounds, reverse preview, and voice-over
  useEffect(() => {
    const v = editorVideoRef.current;
    if (!v) return;
    v.playbackRate = speedRate;
    v.volume = Math.max(0, Math.min(1, originalVolume / 100));
  }, [speedRate, originalVolume, previewUrl, stage]);

  useEffect(() => {
    if (reverseRafRef.current) {
      window.cancelAnimationFrame(reverseRafRef.current);
      reverseRafRef.current = null;
    }
    if (!reversePlayback || !previewPlaying || !editorVideoRef.current) return;
    const v = editorVideoRef.current;
    v.pause();
    let last = performance.now();
    const step = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const minT = trimStartSec || 0;
      const maxT = trimEndSec > minT ? trimEndSec : v.duration || 1;
      const next = v.currentTime - dt * speedRate;
      v.currentTime = next <= minT ? maxT : next;
      reverseRafRef.current = window.requestAnimationFrame(step);
    };
    reverseRafRef.current = window.requestAnimationFrame(step);
    return () => {
      if (reverseRafRef.current) window.cancelAnimationFrame(reverseRafRef.current);
    };
  }, [reversePlayback, previewPlaying, speedRate, trimStartSec, trimEndSec]);

  const loadFilesIntoEditor = async (selectedList: File[]) => {
    setError(null);
    const validVideos = selectedList.filter((f) => f.type.startsWith('video/'));
    if (validVideos.length === 0) {
      setError('Select a supported MP4 or WebM video file.');
      return;
    }
    const oversized = validVideos.find((f) => f.size > maxVideoMb * 1024 * 1024);
    if (oversized) {
      setError(`"${oversized.name}" exceeds the ${maxVideoMb} MB file size limit.`);
      return;
    }

    const builtClips: EditorClip[] = [];
    for (let idx = 0; idx < validVideos.length; idx++) {
      const f = validVideos[idx];
      const meta = await captureVideoFramePoster(f);
      builtClips.push({
        id: `clip_${Date.now()}_${idx}`,
        file: f,
        url: URL.createObjectURL(f),
        durationSec: meta.durationSec,
        trimStart: 0,
        trimEnd: meta.durationSec,
        label: `Clip ${idx + 1}`,
      });
      if (idx === 0) {
        setPosterBlob(meta.blob);
        setPosterDataUrl(meta.dataUrl);
      }
    }

    const first = builtClips[0];
    const totalDur = builtClips.reduce((acc, c) => acc + c.durationSec, 0);
    if (totalDur > effectiveMaxDurationSec + 5) {
      setError(
        `Video duration (${formatDurationClock(totalDur)}) exceeds platform limit (${formatDurationClock(
          effectiveMaxDurationSec
        )}). Trim your clip before posting.`
      );
    }

    idempotencyKeyRef.current = `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    setClips(builtClips);
    setActiveClipIndex(0);
    setFile(first.file);
    setPreviewUrl(first.url);
    setDurationSec(first.durationSec);
    setTrimStartSec(0);
    setTrimEndSec(first.durationSec);
    setCoverSeekSec(Math.min(1, first.durationSec * 0.15));
    setUploadStatus('idle');
    setStage('details');
  };

  const selectVideoFile = async (selected: File) => {
    await loadFilesIntoEditor([selected]);
  };

  const getCapSeconds = (): number => {
    const raw =
      durationCap === '15s'
        ? 15
        : durationCap === '30s'
        ? 30
        : durationCap === '60s'
        ? 60
        : durationCap === '3m'
        ? 180
        : 600;
    return Math.min(raw, effectiveMaxDurationSec);
  };

  const totalSessionRecordedSec =
    sessionClips.reduce((sum, c) => sum + c.durationSec, 0) + recordedSeconds;

  const beginRecording = () => {
    const stream = cameraStreamRef.current;
    if (!stream) {
      setStage('picker');
      return;
    }
    if (durationCap === 'photo') {
      const v = cameraVideoRef.current;
      if (!v) return;
      const canvas = document.createElement('canvas');
      canvas.width = v.videoWidth || 720;
      canvas.height = v.videoHeight || 1280;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.filter = buildVideoFilterCss({ filterPreset, brightness, contrast, saturation });
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        async (blob) => {
          if (!blob) return;
          if (!currentUser) {
            onRequireAuth();
            return;
          }
          const fd = new FormData();
          fd.append('media', new File([blob], `story-${Date.now()}.jpg`, { type: 'image/jpeg' }));
          fd.append('textContent', caption.trim());
          fd.append('soundTitle', soundTitle.trim());
          fd.append('visibility', 'public');
          try {
            await api.createStory(fd);
            onNotify?.('Photo posted to your 24-hour Story!');
            onClose?.();
          } catch (err) {
            onNotify?.(err instanceof Error ? err.message : 'Could not post photo story.');
          }
        },
        'image/jpeg',
        0.88
      );
      return;
    }

    const maxSec = getCapSeconds();
    const alreadyRecorded = sessionClips.reduce((sum, c) => sum + c.durationSec, 0);
    const remainingSec = Math.max(1, maxSec - alreadyRecorded);

    recordChunksRef.current = [];
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
      ? 'video/webm;codecs=vp8,opus'
      : MediaRecorder.isTypeSupported('video/mp4')
      ? 'video/mp4'
      : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    recorderRef.current = recorder;

    let segSeconds = 0;
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
    };
    recorder.onstop = () => {
      const outType = mime.includes('mp4') ? 'video/mp4' : 'video/webm';
      const ext = outType === 'video/mp4' ? 'mp4' : 'webm';
      const blob = new Blob(recordChunksRef.current, { type: outType });
      if (blob.size > 0) {
        const recFile = new File([blob], `aratraders-${Date.now()}.${ext}`, { type: outType });
        const segDur = Math.max(1, segSeconds);
        setSessionClips((prev) => [...prev, { file: recFile, durationSec: segDur }]);
      }
      setRecordedSeconds(0);
      setRecordPaused(false);
    };

    recorder.start(300);
    setRecording(true);
    setRecordPaused(false);
    setRecordedSeconds(0);
    recordTimerRef.current = window.setInterval(() => {
      if (recorderRef.current?.state === 'paused') return;
      segSeconds += 1;
      setRecordedSeconds(segSeconds);
      if (segSeconds >= remainingSec) {
        stopRecordingSegment();
      }
    }, 1000);
  };

  const stopRecordingSegment = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
    setRecordPaused(false);
  };

  const togglePauseRecording = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      setRecordPaused(true);
    } else if (rec.state === 'paused') {
      rec.resume();
      setRecordPaused(false);
    }
  };

  const handleShutterPress = () => {
    if (recording) {
      stopRecordingSegment();
      return;
    }
    if (timerSec > 0 && durationCap !== 'photo') {
      setCountdown(timerSec);
      const id = window.setInterval(() => {
        setCountdown((prev) => {
          if (prev <= 1) {
            window.clearInterval(id);
            beginRecording();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return;
    }
    beginRecording();
  };

  const finishCameraSessionToEditor = async () => {
    if (recording) stopRecordingSegment();
    if (sessionClips.length === 0) return;
    const files = sessionClips.map((c) => c.file);
    setSessionClips([]);
    await loadFilesIntoEditor(files);
  };

  const cycleFlashMode = async () => {
    const next: 'off' | 'on' | 'auto' =
      flashMode === 'off' ? 'on' : flashMode === 'on' ? 'auto' : 'off';
    setFlashMode(next);
    const track = cameraStreamRef.current?.getVideoTracks()[0];
    if (track && 'applyConstraints' in track) {
      try {
        await track.applyConstraints({
          advanced: [{ torch: next !== 'off' } as MediaTrackConstraintSet],
        });
      } catch {
        // front camera uses screen fill fallback
      }
    }
  };

  const handleTapToFocus = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setFocusPoint({ x, y, key: Date.now() });
    window.setTimeout(() => {
      setFocusPoint((prev) => (prev && Date.now() - prev.key >= 900 ? null : prev));
    }, 950);

    const track = cameraStreamRef.current?.getVideoTracks()[0];
    if (track && 'applyConstraints' in track) {
      track
        .applyConstraints({
          advanced: [
            {
              focusMode: 'single-shot',
              pointsOfInterest: [{ x: x / 100, y: y / 100 }],
            } as MediaTrackConstraintSet,
          ],
        })
        .catch(() => {});
    }
  };

  // Multi-clip operations in Editor
  const selectClipInTimeline = (idx: number) => {
    const target = clips[idx];
    if (!target) return;
    setActiveClipIndex(idx);
    setFile(target.file);
    setPreviewUrl(target.url);
    setDurationSec(target.durationSec);
    setTrimStartSec(target.trimStart);
    setTrimEndSec(target.trimEnd);
  };

  const moveClip = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= clips.length) return;
    const next = [...clips];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    setClips(next);
    setActiveClipIndex(targetIdx);
  };

  const splitActiveClipAtPlayhead = () => {
    const current = clips[activeClipIndex];
    const v = editorVideoRef.current;
    if (!current || !v) return;
    const splitAt = Math.round(v.currentTime);
    const minSplit = current.trimStart + 1;
    const maxSplit = (current.trimEnd || current.durationSec) - 1;
    if (splitAt < minSplit || splitAt > maxSplit) {
      onNotify?.('Move the video playhead inside the clip to split it.');
      return;
    }
    const leftClip: EditorClip = {
      ...current,
      id: `${current.id}_a_${Date.now()}`,
      trimEnd: splitAt,
      label: `${current.label} (A)`,
    };
    const rightClip: EditorClip = {
      ...current,
      id: `${current.id}_b_${Date.now()}`,
      trimStart: splitAt,
      label: `${current.label} (B)`,
    };
    const next = [...clips];
    next.splice(activeClipIndex, 1, leftClip, rightClip);
    setClips(next);
    setTrimStartSec(leftClip.trimStart);
    setTrimEndSec(leftClip.trimEnd);
    onNotify?.(`Split clip at ${formatDurationClock(splitAt)}.`);
  };

  const removeClip = (idx: number) => {
    if (clips.length <= 1) return;
    const next = clips.filter((_, i) => i !== idx);
    setClips(next);
    const newIdx = Math.min(idx, next.length - 1);
    setActiveClipIndex(newIdx);
    const chosen = next[newIdx];
    setFile(chosen.file);
    setPreviewUrl(chosen.url);
    setDurationSec(chosen.durationSec);
    setTrimStartSec(chosen.trimStart);
    setTrimEndSec(chosen.trimEnd);
  };

  const handleMergeClipsNow = async () => {
    if (clips.length <= 1) return;
    setMergingClips(true);
    try {
      const merged = await mergeEditorClipsToFile(clips);
      await loadFilesIntoEditor([merged]);
      onNotify?.('Merged all clips into one video!');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Could not merge clips.');
    } finally {
      setMergingClips(false);
    }
  };

  // Voice-Over Recording
  const toggleVoiceOverRecording = async () => {
    if (recordingVoice) {
      if (voiceRecorderRef.current && voiceRecorderRef.current.state !== 'inactive') {
        voiceRecorderRef.current.stop();
      }
      setRecordingVoice(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceChunksRef.current = [];
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const rec = new MediaRecorder(stream, { mimeType: mime });
      voiceRecorderRef.current = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(voiceChunksRef.current, { type: 'audio/webm' });
        if (blob.size > 0) {
          if (voiceOverUrl) URL.revokeObjectURL(voiceOverUrl);
          setVoiceOverBlob(blob);
          setVoiceOverUrl(URL.createObjectURL(blob));
          onNotify?.('Voice-over recorded! Preview to hear your mix.');
        }
      };
      rec.start(200);
      setRecordingVoice(true);
      if (editorVideoRef.current) {
        editorVideoRef.current.currentTime = trimStartSec;
        editorVideoRef.current.play().catch(() => {});
      }
    } catch {
      onNotify?.('Microphone permission is required for voice-over recording.');
    }
  };

  const captureCustomCoverFrame = async () => {
    if (!file) return;
    const res = await captureVideoFramePoster(file, coverSeekSec);
    if (res.blob && res.dataUrl) {
      setPosterBlob(res.blob);
      setPosterDataUrl(res.dataUrl);
      onNotify?.(`Cover updated to frame at ${formatDurationClock(coverSeekSec)}.`);
    }
  };

  const handleFilesFromDevice = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    const mapped = list.map((f) => ({ file: f, url: URL.createObjectURL(f) }));
    setPickedFiles((prev) => [...mapped, ...prev]);
    if (!selectMultiple) {
      const firstVideo = list.find((f) => f.type.startsWith('video/')) || list[0];
      if (firstVideo.type.startsWith('video/')) {
        void selectVideoFile(firstVideo);
      } else if (firstVideo.type.startsWith('image/')) {
        if (!currentUser) {
          onRequireAuth();
          return;
        }
        const fd = new FormData();
        fd.append('media', firstVideo);
        fd.append('visibility', 'public');
        api
          .createStory(fd)
          .then(() => {
            onNotify?.('Photo posted to your 24h Story!');
            onClose?.();
          })
          .catch((err) => onNotify?.(err instanceof Error ? err.message : 'Story upload failed.'));
      }
    }
  };

  const handleAiAssist = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setAiBusy(true);
    try {
      const res = await api.aiVideoAssist({
        topic: caption.trim() || soundTitle.trim() || category,
        existingCaption: caption,
        posterBase64: posterDataUrl ? posterDataUrl.split(',')[1] : null,
        posterMime: posterDataUrl ? 'image/jpeg' : null,
      });
      const tags = res.assist.hashtags.map((h) => `#${h.replace(/^#/, '')}`).join(' ');
      setCaption(`${res.assist.suggestedCaption}${tags ? ` ${tags}` : ''}`.trim());
      if (res.assist.category) setCategory(res.assist.category);
      if (res.assist.autoSubtitles) setSubtitles(res.assist.autoSubtitles);
      onNotify?.('Generated caption, hashtags & subtitles.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Assist unavailable.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleSafetyCheck = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setAiBusy(true);
    try {
      const res = await api.aiModerate(`${caption}\n${overlayText}\n${subtitles}`, 'video');
      setSafetyResult({ safe: res.moderation.safe, summary: res.moderation.summary });
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Safety check unavailable.');
    } finally {
      setAiBusy(false);
    }
  };

  const executeUpload = async (overrideStatus?: 'published' | 'draft' | 'scheduled') => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!file) {
      setError('Record or choose a video first.');
      return;
    }

    const modeToUse = overrideStatus || publishMode;
    setUploading(true);
    setUploadStatus('uploading');
    setProgress(1);
    setError(null);

    const controller = new AbortController();
    uploadAbortRef.current = controller;

    try {
      // Auto-merge if user has multiple clips on the timeline
      let uploadFile = file;
      if (clips.length > 1) {
        setUploadStatus('processing');
        uploadFile = await mergeEditorClipsToFile(clips);
      }

      const fd = new FormData();
      fd.append('video', uploadFile, uploadFile.name);
      if (posterBlob) fd.append('poster', posterBlob, 'poster.jpg');
      if (voiceOverBlob) fd.append('voiceover', voiceOverBlob, 'voiceover.webm');
      fd.append('caption', caption.trim());
      fd.append('soundTitle', soundTitle.trim() || `Original sound - @${currentUser.username}`);
      fd.append('category', category);
      fd.append('durationSec', String(Math.max(1, durationSec)));
      fd.append('visibility', visibility);
      fd.append('status', modeToUse);
      if (modeToUse === 'scheduled' && scheduledDate) {
        fd.append('scheduledAt', String(new Date(scheduledDate).getTime()));
      }
      fd.append('filterPreset', filterPreset);
      fd.append('brightness', String(brightness));
      fd.append('contrast', String(contrast));
      fd.append('saturation', String(saturation));
      fd.append('rotationDeg', String(rotationDeg));
      fd.append('cropAspect', cropAspect);
      fd.append('speedRate', String(speedRate));
      fd.append('overlayText', overlayText.trim());
      fd.append('textAnimation', textAnimation);
      fd.append('stickerOverlay', stickerOverlay);
      fd.append('subtitles', subtitles.trim());
      fd.append('originalVolume', String(originalVolume));
      fd.append('musicVolume', String(musicVolume));
      fd.append('soundStartSec', String(soundStartSec));
      fd.append('trimStartSec', String(trimStartSec));
      fd.append('trimEndSec', String(trimEndSec));
      if (country) fd.append('country', country);
      if (language) fd.append('language', language);
      fd.append('allowComments', String(allowComments));
      fd.append('allowDuet', String(allowDuet));
      fd.append('allowStitch', String(allowStitch));
      fd.append('allowDownload', String(allowDownload));
      fd.append('idempotencyKey', idempotencyKeyRef.current);
      if (remixSource?.mode === 'duet') fd.append('duetOfVideoId', remixSource.video.id);
      if (remixSource?.mode === 'stitch') fd.append('stitchOfVideoId', remixSource.video.id);

      const res = await api.uploadVideoWithProgress(
        fd,
        (pct, info) => {
          setProgress(pct);
          if (info) {
            setUploadInfo(info);
            setUploadStatus(info.phase);
          }
        },
        { signal: controller.signal, idempotencyKey: idempotencyKeyRef.current }
      );

      setUploadStatus('published');
      try {
        localStorage.removeItem(LOCAL_DRAFT_KEY);
      } catch {
        // ignore
      }
      onUploaded(res.video);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setUploadStatus('cancelled');
        setError('Upload cancelled. Your edits are still safe.');
      } else {
        setUploadStatus('failed');
        setError(err instanceof Error ? err.message : 'Upload failed. Tap Retry to resume safely.');
      }
    } finally {
      setUploading(false);
      uploadAbortRef.current = null;
    }
  };

  const handlePublish = (e: React.FormEvent) => {
    e.preventDefault();
    void executeUpload();
  };

  const activeFilterCss = buildVideoFilterCss({
    filterPreset,
    brightness: stage === 'camera' ? Math.round(100 + exposureLevel * 12) : brightness,
    contrast,
    saturation,
  });

  const durationModes = (
    [
      { id: '15s' as const, label: '15s', sec: 15 },
      { id: '30s' as const, label: '30s', sec: 30 },
      { id: '60s' as const, label: '60s', sec: 60 },
      { id: '3m' as const, label: '3m', sec: 180 },
      { id: '10m' as const, label: '10m', sec: 600 },
      { id: 'photo' as const, label: 'Photo', sec: 0 },
    ] as const
  ).filter((m) => m.id === 'photo' || m.sec <= effectiveMaxDurationSec || m.id === '15s');

  // ── STAGE 1: FULL-SCREEN TIKTOK CAMERA ──────────────────────────────────────
  if (stage === 'camera') {
    const capSec = getCapSeconds();
    const progressPct =
      durationCap === 'photo' ? 0 : Math.min(100, (totalSessionRecordedSec / Math.max(1, capSec)) * 100);

    return (
      <div className="fixed inset-0 lg:left-[244px] z-[55] bg-black text-white flex items-center justify-center">
        <div
          className="relative w-full h-full lg:max-w-[460px] lg:h-[94dvh] lg:rounded-3xl overflow-hidden bg-zinc-950"
          onClick={handleTapToFocus}
        >
          {/* Live Camera Preview */}
          <video
            ref={cameraVideoRef}
            autoPlay
            muted
            playsInline
            style={{
              filter: activeFilterCss,
              transform: `${facingMode === 'user' ? 'scaleX(-1)' : ''} scale(${zoomLevel})`.trim(),
            }}
            className="w-full h-full object-cover transition-transform duration-150"
          />

          {/* 3x3 Rule of Thirds Grid Lines */}
          {showGrid && (
            <div className="pointer-events-none absolute inset-0 z-10 grid grid-cols-3 grid-rows-3">
              {Array.from({ length: 9 }).map((_, idx) => (
                <div key={idx} className="border border-white/25" />
              ))}
            </div>
          )}

          {/* Tap-to-focus ring */}
          {focusPoint && (
            <div
              key={focusPoint.key}
              style={{ left: `${focusPoint.x}%`, top: `${focusPoint.y}%` }}
              className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 w-16 h-16 rounded-full border-2 border-amber-300 animate-ping"
            />
          )}

          {/* Soft screen flash illumination on front camera */}
          {flashMode !== 'off' && facingMode === 'user' && (
            <div className="pointer-events-none absolute inset-0 ring-[24px] ring-white/40" />
          )}

          {/* Segmented Top Recording Progress Bar */}
          {durationCap !== 'photo' && (
            <div className="absolute top-1.5 inset-x-3 z-30 h-1.5 rounded-full bg-white/25 overflow-hidden flex">
              <div
                style={{ width: `${progressPct}%` }}
                className="h-full bg-[#fe2c55] transition-all duration-300"
              />
            </div>
          )}

          {/* Camera Error / Fallback */}
          {cameraError && (
            <div
              className="absolute inset-0 z-20 bg-zinc-950/92 flex flex-col items-center justify-center p-8 text-center gap-4"
              onClick={(e) => e.stopPropagation()}
            >
              <Camera className="w-12 h-12 text-white/40" />
              <p className="text-sm text-white/75 max-w-xs">{cameraError}</p>
              <button
                type="button"
                onClick={() => setStage('picker')}
                className="h-11 px-6 rounded-full bg-[#fe2c55] text-white text-sm font-semibold"
              >
                Upload from gallery
              </button>
            </div>
          )}

          {/* Countdown overlay */}
          {countdown > 0 && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/30">
              <span className="text-8xl font-extrabold text-white drop-shadow-2xl tabular-nums">
                {countdown}
              </span>
            </div>
          )}

          {/* Recording indicator & duration */}
          {(recording || sessionClips.length > 0) && (
            <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-black/65 border border-white/15 text-white text-xs font-bold tabular-nums flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full ${
                  recording && !recordPaused ? 'bg-[#fe2c55] animate-pulse' : 'bg-amber-400'
                }`}
              />
              <span>
                {formatDurationClock(totalSessionRecordedSec)} / {formatDurationClock(capSec)}
              </span>
              {sessionClips.length > 0 && (
                <span className="text-white/70">· {sessionClips.length} clips</span>
              )}
            </div>
          )}

          {/* Remix source banner */}
          {remixSource && (
            <div
              className="absolute top-16 left-3 z-20 px-3 py-1 rounded-full bg-black/65 text-[11px] text-white flex items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="capitalize font-semibold">{remixSource.mode}</span>
              <span>@{remixSource.video.author.username}</span>
              {onClearRemixSource && (
                <button type="button" onClick={onClearRemixSource}>
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Top Bar: Close | Sound Library | Grid Toggle */}
          <div
            className="absolute top-3 inset-x-0 z-20 px-3.5 py-2 flex items-center justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose?.();
              }}
              aria-label="Close camera"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-white drop-shadow"
            >
              <X className="w-6 h-6" />
            </button>

            <button
              type="button"
              onClick={() => setSoundSheetOpen(true)}
              className="h-9 px-4 rounded-full bg-black/55 backdrop-blur-md text-white text-xs font-semibold inline-flex items-center gap-1.5 max-w-[210px] border border-white/15"
            >
              <Music2 className="w-3.5 h-3.5 shrink-0 text-[#fe2c55]" />
              <span className="truncate">{soundTitle || 'Add sound'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowGrid((g) => !g)}
              aria-label="Toggle grid lines"
              className={`min-h-[44px] min-w-[44px] flex items-center justify-center drop-shadow ${
                showGrid ? 'text-[#fe2c55]' : 'text-white'
              }`}
            >
              <Grid3x3 className="w-5 h-5" />
            </button>
          </div>

          {/* Right Vertical Camera Tools Rail */}
          <div
            className="absolute right-2.5 top-16 z-20 flex flex-col items-center gap-3.5 text-[11px] font-medium text-white drop-shadow"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
              className="flex flex-col items-center gap-0.5 min-w-[44px]"
            >
              <RefreshCw className="w-6 h-6" />
              <span>Flip</span>
            </button>
            <button
              type="button"
              onClick={() => void cycleFlashMode()}
              className="flex flex-col items-center gap-0.5 min-w-[44px]"
            >
              {flashMode === 'off' ? (
                <ZapOff className="w-6 h-6" />
              ) : (
                <Zap className="w-6 h-6 text-amber-300" />
              )}
              <span className="capitalize">{flashMode}</span>
            </button>
            <button
              type="button"
              onClick={() => setTimerSec((t) => (t === 0 ? 3 : t === 3 ? 10 : 0))}
              className="flex flex-col items-center gap-0.5 min-w-[44px]"
            >
              <Timer className={`w-6 h-6 ${timerSec > 0 ? 'text-[#fe2c55]' : ''}`} />
              <span>{timerSec > 0 ? `${timerSec}s` : 'Timer'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setSpeedRate((s) => (s === 0.5 ? 1 : s === 1 ? 1.5 : s === 1.5 ? 2 : 0.5))
              }
              className="flex flex-col items-center gap-0.5 min-w-[44px]"
            >
              <Gauge className="w-6 h-6" />
              <span className="tabular-nums">{speedRate}x</span>
            </button>
            <button
              type="button"
              onClick={() => setProDrawerOpen((p) => !p)}
              className="flex flex-col items-center gap-0.5 min-w-[44px]"
            >
              <Sliders className={`w-6 h-6 ${proDrawerOpen ? 'text-[#fe2c55]' : ''}`} />
              <span>Pro</span>
            </button>
            <button
              type="button"
              onClick={() => setShowEffectsBar((e) => !e)}
              className="flex flex-col items-center gap-0.5 min-w-[44px]"
            >
              <Layers className={`w-6 h-6 ${filterPreset !== 'normal' ? 'text-[#fe2c55]' : ''}`} />
              <span>Filters</span>
            </button>
            <button
              type="button"
              onClick={() => setFilterPreset((p) => (p === 'beauty' ? 'normal' : 'beauty'))}
              className="flex flex-col items-center gap-0.5 min-w-[44px]"
            >
              <Wand2 className={`w-6 h-6 ${filterPreset === 'beauty' ? 'text-[#fe2c55]' : ''}`} />
              <span>Beauty</span>
            </button>
          </div>

          {/* Pro Camera Controls Drawer (Zoom, Exposure, Resolution, FPS) */}
          {proDrawerOpen && (
            <div
              className="absolute left-3 right-16 top-20 z-20 rounded-2xl bg-black/75 backdrop-blur-md border border-white/15 p-3 space-y-2.5 text-xs"
              onClick={(e) => e.stopPropagation()}
            >
              <div>
                <div className="flex justify-between text-white/75 mb-1">
                  <span>Zoom</span>
                  <span className="tabular-nums">{zoomLevel.toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={4}
                  step={0.1}
                  value={zoomLevel}
                  onChange={(e) => setZoomLevel(Number(e.target.value))}
                  className="w-full accent-[#fe2c55]"
                />
              </div>
              <div>
                <div className="flex justify-between text-white/75 mb-1">
                  <span>Exposure</span>
                  <span className="tabular-nums">
                    {exposureLevel > 0 ? `+${exposureLevel.toFixed(1)}` : exposureLevel.toFixed(1)} EV
                  </span>
                </div>
                <input
                  type="range"
                  min={-2}
                  max={2}
                  step={0.2}
                  value={exposureLevel}
                  onChange={(e) => setExposureLevel(Number(e.target.value))}
                  className="w-full accent-[#fe2c55]"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1">
                  {(['480p', '720p', '1080p'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      disabled={recording}
                      onClick={() => setResolution(r)}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold ${
                        resolution === r ? 'bg-[#fe2c55] text-white' : 'bg-white/10 text-white/75'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  {([24, 30, 60] as const).map((fps) => (
                    <button
                      key={fps}
                      type="button"
                      disabled={recording}
                      onClick={() => setFrameRate(fps)}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold ${
                        frameRate === fps ? 'bg-white text-black' : 'bg-white/10 text-white/75'
                      }`}
                    >
                      {fps}fps
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Bottom Controls Overlay */}
          <div
            className="absolute inset-x-0 bottom-0 z-20 pb-7 pt-10 px-4 bg-gradient-to-t from-black/90 via-black/45 to-transparent space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Optional Filters Strip */}
            {showEffectsBar && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {FILTER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setFilterPreset(preset.id)}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                      filterPreset === preset.id
                        ? 'bg-white text-black border-white'
                        : 'bg-black/55 text-white border-white/25'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            {/* Mode & Duration Selector: 15s | 30s | 60s | 3m | 10m | Photo */}
            <div className="flex items-center justify-center gap-2 overflow-x-auto no-scrollbar text-xs font-semibold">
              {durationModes.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={recording || sessionClips.length > 0}
                  onClick={() => setDurationCap(opt.id)}
                  className={`px-2.5 py-1 rounded-full transition-colors whitespace-nowrap ${
                    durationCap === opt.id
                      ? 'bg-white text-black'
                      : 'text-white/75 hover:text-white disabled:opacity-40'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Bottom Action Row: Effects/Pause | Shutter | Upload/Next */}
            <div className="flex items-center justify-around">
              {recording ? (
                <button
                  type="button"
                  onClick={togglePauseRecording}
                  className="flex flex-col items-center gap-1 min-w-[60px]"
                >
                  <span className="w-11 h-11 rounded-full bg-white/15 border border-white/25 flex items-center justify-center">
                    {recordPaused ? (
                      <Play className="w-5 h-5 text-white fill-white" />
                    ) : (
                      <Pause className="w-5 h-5 text-white" />
                    )}
                  </span>
                  <span className="text-[11px] font-medium text-white">
                    {recordPaused ? 'Resume' : 'Pause'}
                  </span>
                </button>
              ) : sessionClips.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setSessionClips((prev) => prev.slice(0, -1))}
                  className="flex flex-col items-center gap-1 min-w-[60px]"
                >
                  <span className="w-11 h-11 rounded-full bg-white/15 border border-white/25 flex items-center justify-center">
                    <RotateCcw className="w-5 h-5 text-white" />
                  </span>
                  <span className="text-[11px] font-medium text-white">Undo clip</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowEffectsBar((e) => !e)}
                  className="flex flex-col items-center gap-1 min-w-[60px]"
                >
                  <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#fe2c55] to-amber-500 flex items-center justify-center shadow">
                    <Sparkles className="w-5 h-5 text-white" />
                  </span>
                  <span className="text-[11px] font-medium text-white">Effects</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleShutterPress}
                aria-label={recording ? 'Stop clip' : 'Start recording'}
                className="w-[74px] h-[74px] rounded-full border-4 border-white/90 p-1.5 flex items-center justify-center active:scale-95 transition-transform"
              >
                {recording ? (
                  <span className="w-7 h-7 rounded-lg bg-[#fe2c55] flex items-center justify-center">
                    <Square className="w-3.5 h-3.5 fill-white text-white" />
                  </span>
                ) : (
                  <span
                    className={`w-full h-full rounded-full ${
                      durationCap === 'photo' ? 'bg-white' : 'bg-[#fe2c55]'
                    }`}
                  />
                )}
              </button>

              {sessionClips.length > 0 && !recording ? (
                <button
                  type="button"
                  onClick={() => void finishCameraSessionToEditor()}
                  className="flex flex-col items-center gap-1 min-w-[60px]"
                >
                  <span className="w-11 h-11 rounded-full bg-[#fe2c55] flex items-center justify-center shadow-lg">
                    <Check className="w-5 h-5 text-white stroke-[2.8]" />
                  </span>
                  <span className="text-[11px] font-bold text-white">Edit ({sessionClips.length})</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => setStage('picker')}
                  className="flex flex-col items-center gap-1 min-w-[60px] disabled:opacity-40"
                >
                  <span className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center">
                    <ImageIcon className="w-5 h-5 text-white" />
                  </span>
                  <span className="text-[11px] font-medium text-white">Upload</span>
                </button>
              )}
            </div>
          </div>

          <SoundLibrarySheet
            open={soundSheetOpen}
            currentUser={currentUser}
            selectedSoundTitle={soundTitle}
            soundStartSec={soundStartSec}
            originalVolume={originalVolume}
            musicVolume={musicVolume}
            onRequireAuth={onRequireAuth}
            onSelectSound={({ soundTitle: t, soundStartSec: st, originalVolume: ov, musicVolume: mv }) => {
              setSoundTitle(t);
              setSoundStartSec(st);
              setOriginalVolume(ov);
              setMusicVolume(mv);
            }}
            onClose={() => setSoundSheetOpen(false)}
          />
        </div>
      </div>
    );
  }

  // ── STAGE 2: DARK TIKTOK MEDIA PICKER WITH MULTI-CLIP SUPPORT ───────────────
  if (stage === 'picker') {
    const filteredPicked = pickedFiles.filter((p) => {
      if (pickerTab === 'videos') return p.file.type.startsWith('video/');
      if (pickerTab === 'photos') return p.file.type.startsWith('image/');
      return true;
    });

    const toggleMultiPick = (idx: number) => {
      setSelectedMultiIndices((prev) =>
        prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
      );
    };

    const proceedSelectedMulti = () => {
      const files = selectedMultiIndices
        .map((idx) => filteredPicked[idx]?.file)
        .filter((f): f is File => Boolean(f && f.type.startsWith('video/')));
      if (files.length === 0) {
        onNotify?.('Select at least one video clip to edit.');
        return;
      }
      setSelectedMultiIndices([]);
      void loadFilesIntoEditor(files);
    };

    return (
      <div className="fixed inset-0 lg:left-[244px] z-[55] bg-black text-white flex flex-col">
        <div className="max-w-3xl w-full mx-auto flex-1 flex flex-col overflow-hidden">
          <div className="p-3.5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => onClose?.()}
              aria-label="Close picker"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-white"
            >
              <X className="w-6 h-6" />
            </button>
            <span className="text-sm font-bold">Select media</span>
            <div className="w-11" />
          </div>

          <div className="px-4 space-y-4">
            <button
              type="button"
              onClick={() => setStage('camera')}
              className="w-full h-24 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 flex flex-col items-center justify-center gap-1.5 transition-colors"
            >
              <Camera className="w-6 h-6 text-white" />
              <span className="text-sm font-semibold">Open Camera</span>
            </button>

            <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
              {FILTER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setFilterPreset(preset.id)}
                  className={`shrink-0 w-16 h-16 rounded-xl bg-gradient-to-br ${preset.tint} flex flex-col items-center justify-end p-1.5 border-2 transition-colors ${
                    filterPreset === preset.id ? 'border-white' : 'border-transparent'
                  }`}
                >
                  <span className="text-[10px] font-bold text-white drop-shadow">{preset.label}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-base font-bold">Device media</span>
              <button
                type="button"
                onClick={() => setShowFileSize((s) => !s)}
                className="h-8 px-3 rounded-full bg-zinc-900 border border-white/10 text-xs text-white/80 inline-flex items-center gap-1.5"
              >
                <span>File size</span>
                {showFileSize ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              </button>
            </div>

            <div className="grid grid-cols-3 border-b border-white/10">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'videos', label: 'Videos' },
                  { id: 'photos', label: 'Photos' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setPickerTab(t.id)}
                  className={`py-2.5 text-sm font-semibold border-b-2 transition-colors ${
                    pickerTab === t.id
                      ? 'border-white text-white'
                      : 'border-transparent text-white/50'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple={selectMultiple}
            accept={
              pickerTab === 'videos'
                ? 'video/mp4,video/webm,video/quicktime'
                : pickerTab === 'photos'
                ? 'image/jpeg,image/png,image/webp'
                : 'video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp'
            }
            onChange={(e) => handleFilesFromDevice(e.target.files)}
            className="hidden"
          />

          <div className="flex-1 overflow-y-auto p-3">
            {filteredPicked.length === 0 ? (
              <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center gap-4 px-6">
                <Film className="w-10 h-10 text-white/35" />
                <p className="text-sm text-white/70 max-w-xs">
                  Choose real MP4 or WebM videos (up to {maxVideoMb} MB) or photos directly from your device.
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-11 px-6 rounded-full bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold inline-flex items-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  Browse device gallery
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="aspect-square bg-zinc-900 flex flex-col items-center justify-center gap-1 text-xs text-white/75"
                >
                  <Upload className="w-5 h-5" />
                  <span>Add more</span>
                </button>
                {filteredPicked.map((item, idx) => {
                  const multiPos = selectedMultiIndices.indexOf(idx);
                  return (
                    <button
                      key={`${item.file.name}_${idx}`}
                      type="button"
                      onClick={() => {
                        if (selectMultiple) {
                          toggleMultiPick(idx);
                        } else if (item.file.type.startsWith('video/')) {
                          void selectVideoFile(item.file);
                        }
                      }}
                      className="relative aspect-square bg-zinc-900 overflow-hidden"
                    >
                      {item.file.type.startsWith('video/') ? (
                        <video
                          src={item.url}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <img src={item.url} alt={item.file.name} className="w-full h-full object-cover" />
                      )}
                      {selectMultiple && (
                        <span
                          className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center border ${
                            multiPos >= 0
                              ? 'bg-[#fe2c55] border-[#fe2c55] text-white'
                              : 'bg-black/50 border-white/70 text-transparent'
                          }`}
                        >
                          {multiPos >= 0 ? multiPos + 1 : ''}
                        </span>
                      )}
                      {showFileSize && (
                        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-semibold tabular-nums">
                          {(item.file.size / (1024 * 1024)).toFixed(1)} MB
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="p-4 border-t border-white/10 flex items-center justify-between pb-safe">
            <button
              type="button"
              onClick={() => {
                setSelectMultiple((s) => !s);
                setSelectedMultiIndices([]);
              }}
              className="inline-flex items-center gap-2 text-sm text-white"
            >
              <span
                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                  selectMultiple ? 'bg-[#fe2c55] border-[#fe2c55]' : 'border-white/60'
                }`}
              >
                {selectMultiple && <Check className="w-3 h-3 text-white" />}
              </span>
              Select multiple clips
            </button>
            {selectMultiple && selectedMultiIndices.length > 0 ? (
              <button
                type="button"
                onClick={proceedSelectedMulti}
                className="h-9 px-5 rounded-full bg-[#fe2c55] text-white text-xs font-semibold"
              >
                Edit ({selectedMultiIndices.length})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-5 rounded-full bg-[#fe2c55] text-white text-xs font-semibold"
              >
                Choose file
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── STAGE 3: PROFESSIONAL VIDEO EDITOR & PUBLISHING PIPELINE ────────────────
  return (
    <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] pb-24 lg:pb-12">
      <div className="max-w-5xl mx-auto px-4 py-4 space-y-4">
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
          <button
            type="button"
            onClick={() => setStage('camera')}
            className="min-h-[40px] inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]"
          >
            <ArrowLeft className="w-5 h-5" /> Camera
          </button>
          <h1 className="text-base font-bold">Video Editor &amp; Publish</h1>
          <button
            type="button"
            disabled={uploading || !file}
            onClick={() => void executeUpload('draft')}
            className="h-9 px-3 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> Save Draft
          </button>
        </div>

        {/* Auto-Saved Local Draft Recovery Banner */}
        {recoverableDraft && (
          <div className="rounded-xl bg-amber-500/12 border border-amber-500/35 px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
            <span>Found unfinished editing settings from your previous session.</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={restoreLocalDraft}
                className="px-3 py-1 rounded-lg bg-amber-500 text-black font-semibold"
              >
                Restore
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecoverableDraft(null);
                  try {
                    localStorage.removeItem(LOCAL_DRAFT_KEY);
                  } catch {
                    // ignore
                  }
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-[#fe2c55]/12 border border-[#fe2c55]/40 px-4 py-3 text-xs text-[#fe2c55] flex items-center justify-between gap-3">
            <span>{error}</span>
            {uploadStatus === 'failed' && (
              <button
                type="button"
                onClick={() => void executeUpload()}
                className="px-3 py-1.5 rounded-lg bg-[#fe2c55] text-white font-semibold shrink-0"
              >
                Retry Upload
              </button>
            )}
          </div>
        )}

        <form onSubmit={handlePublish} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Live Edited Video Preview */}
          <div className="lg:col-span-5 space-y-3">
            <div
              className={`relative ${getCropAspectClass(
                cropAspect
              )} max-h-[500px] mx-auto rounded-2xl overflow-hidden bg-black border border-[var(--border-subtle)]`}
            >
              {previewUrl && (
                <video
                  ref={editorVideoRef}
                  src={previewUrl}
                  playsInline
                  onPlay={() => {
                    setPreviewPlaying(true);
                    if (voiceAudioRef.current && voiceOverUrl) {
                      voiceAudioRef.current.currentTime = 0;
                      voiceAudioRef.current.play().catch(() => {});
                    }
                  }}
                  onPause={() => {
                    if (!reversePlayback) setPreviewPlaying(false);
                    voiceAudioRef.current?.pause();
                  }}
                  onTimeUpdate={(e) => {
                    const el = e.currentTarget;
                    if (!reversePlayback && trimEndSec > trimStartSec && el.currentTime >= trimEndSec) {
                      el.currentTime = trimStartSec;
                    }
                  }}
                  style={{
                    filter: activeFilterCss,
                    transform: rotationDeg ? `rotate(${rotationDeg}deg)` : undefined,
                  }}
                  className="w-full h-full object-cover transition-transform"
                />
              )}

              {voiceOverUrl && <audio ref={voiceAudioRef} src={voiceOverUrl} className="hidden" />}

              {/* Live Overlay Text */}
              {overlayText && (
                <div className="pointer-events-none absolute top-10 inset-x-4 flex justify-center">
                  <span
                    className={`px-3 py-1 rounded-lg bg-black/70 text-white text-xs font-bold ${getTextAnimationClass(
                      textAnimation
                    )}`}
                  >
                    {overlayText}
                  </span>
                </div>
              )}

              {/* Live Sticker Overlay */}
              {stickerOverlay && (
                <div className="pointer-events-none absolute top-4 right-4 text-4xl drop-shadow-lg">
                  {stickerOverlay}
                </div>
              )}

              {/* Live Subtitles */}
              {subtitles && (
                <div className="pointer-events-none absolute bottom-14 inset-x-4 flex justify-center">
                  <span className="px-2.5 py-1 rounded bg-black/70 text-white text-[11px] text-center line-clamp-2">
                    {subtitles}
                  </span>
                </div>
              )}

              {/* Bottom Preview Controls Bar */}
              <div className="absolute bottom-2 inset-x-2 flex items-center justify-between px-3 py-1.5 rounded-xl bg-black/65 text-white text-xs">
                <button
                  type="button"
                  onClick={() => {
                    const v = editorVideoRef.current;
                    if (!v) return;
                    if (reversePlayback) {
                      setPreviewPlaying((p) => !p);
                    } else if (v.paused) {
                      if (v.currentTime < trimStartSec || (trimEndSec > 0 && v.currentTime >= trimEndSec)) {
                        v.currentTime = trimStartSec;
                      }
                      v.play().catch(() => {});
                    } else {
                      v.pause();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 font-semibold"
                >
                  {previewPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-white" />}
                  <span>{previewPlaying ? 'Pause' : 'Preview'}</span>
                </button>
                <div className="flex items-center gap-2 text-[11px] tabular-nums">
                  <span>{speedRate}x</span>
                  {reversePlayback && <span className="text-[#fe2c55] font-bold">REV</span>}
                  <span>{formatDurationClock(durationSec)}</span>
                </div>
              </div>
            </div>

            {/* Quick Sound & Cover Preview Row */}
            <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)]">
              {posterDataUrl ? (
                <img
                  src={posterDataUrl}
                  alt="Cover preview"
                  className="w-11 h-14 rounded-lg object-cover shrink-0 border border-[var(--border-subtle)]"
                />
              ) : (
                <div className="w-11 h-14 rounded-lg bg-black/40 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold truncate">
                  {soundTitle || (currentUser ? `Original sound - @${currentUser.username}` : 'Original sound')}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {clips.length} {clips.length === 1 ? 'clip' : 'clips'} · {cropAspect} ·{' '}
                  {file ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` : '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSoundSheetOpen(true)}
                className="h-8 px-3 rounded-lg bg-[#fe2c55]/15 text-[#fe2c55] text-xs font-semibold shrink-0"
              >
                Sound
              </button>
            </div>
          </div>

          {/* Right Column: Tabbed Professional Editor & Publishing Form */}
          <div className="lg:col-span-7 space-y-4">
            {/* Editor Tool Tabs */}
            <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)]">
              {(
                [
                  { id: 'post', label: 'Details', icon: Globe },
                  { id: 'clips', label: 'Clips', icon: Scissors },
                  { id: 'color', label: 'Color', icon: Sliders },
                  { id: 'audio', label: 'Audio', icon: Volume2 },
                  { id: 'text', label: 'Text/Cover', icon: Type },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setEditorTab(t.id)}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
                      editorTab === t.id
                        ? 'bg-[#fe2c55] text-white'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t.label}</span>
                  </button>
                );
              })}
            </div>

            {/* TAB 1: CLIPS, TRIM, SPLIT, REORDER, MERGE, SPEED & REVERSE */}
            {editorTab === 'clips' && (
              <div className="space-y-4 p-4 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)]">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold">Timeline Clips ({clips.length})</h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={splitActiveClipAtPlayhead}
                      className="h-8 px-2.5 rounded-lg bg-[var(--surface-2)] text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Scissors className="w-3.5 h-3.5" /> Split at playhead
                    </button>
                    {clips.length > 1 && (
                      <button
                        type="button"
                        disabled={mergingClips}
                        onClick={() => void handleMergeClipsNow()}
                        className="h-8 px-2.5 rounded-lg bg-[#fe2c55] text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        {mergingClips && <Loader2 className="w-3 h-3 animate-spin" />}
                        Merge all
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  {clips.map((c, idx) => (
                    <div
                      key={c.id}
                      onClick={() => selectClipInTimeline(idx)}
                      className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer ${
                        idx === activeClipIndex
                          ? 'border-[#fe2c55] bg-[#fe2c55]/10'
                          : 'border-[var(--border-subtle)] bg-[var(--surface-0)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{c.label}</p>
                        <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {formatDurationClock(c.trimStart)} – {formatDurationClock(c.trimEnd || c.durationSec)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveClip(idx, -1)}
                          className="w-7 h-7 rounded-lg bg-[var(--surface-1)] flex items-center justify-center disabled:opacity-35"
                          aria-label="Move clip left"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === clips.length - 1}
                          onClick={() => moveClip(idx, 1)}
                          className="w-7 h-7 rounded-lg bg-[var(--surface-1)] flex items-center justify-center disabled:opacity-35"
                          aria-label="Move clip right"
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        {clips.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeClip(idx)}
                            className="w-7 h-7 rounded-lg bg-rose-500/15 text-rose-500 flex items-center justify-center"
                            aria-label="Delete clip"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {durationSec > 1 && (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-xs text-[var(--text-muted)] mb-1">
                        Trim start ({formatDurationClock(trimStartSec)})
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, trimEndSec - 1)}
                        value={trimStartSec}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setTrimStartSec(v);
                          setClips((prev) =>
                            prev.map((c, i) => (i === activeClipIndex ? { ...c, trimStart: v } : c))
                          );
                        }}
                        className="w-full accent-[#fe2c55]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[var(--text-muted)] mb-1">
                        Trim end ({formatDurationClock(trimEndSec)})
                      </label>
                      <input
                        type="range"
                        min={Math.min(durationSec, trimStartSec + 1)}
                        max={durationSec}
                        value={trimEndSec}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setTrimEndSec(v);
                          setClips((prev) =>
                            prev.map((c, i) => (i === activeClipIndex ? { ...c, trimEnd: v } : c))
                          );
                        }}
                        className="w-full accent-[#fe2c55]"
                      />
                    </div>
                  </div>
                )}

                {/* Speed & Reverse Playback */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-[var(--text-muted)] mr-1">Speed:</span>
                    {[0.5, 1, 1.5, 2].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setSpeedRate(r)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold tabular-nums ${
                          speedRate === r ? 'bg-[#fe2c55] text-white' : 'bg-[var(--surface-0)]'
                        }`}
                      >
                        {r}x
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setReversePlayback((r) => !r)}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                      reversePlayback ? 'bg-[#fe2c55] text-white' : 'bg-[var(--surface-0)]'
                    }`}
                  >
                    <Rewind className="w-3.5 h-3.5" /> Reverse preview
                  </button>
                </div>
              </div>
            )}

            {/* TAB 2: COLOR GRADING, FILTERS, ROTATE & CROP */}
            {editorTab === 'color' && (
              <div className="space-y-4 p-4 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)]">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {FILTER_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setFilterPreset(p.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                        filterPreset === p.id
                          ? 'bg-[#fe2c55] text-white'
                          : 'bg-[var(--surface-0)] text-[var(--text-primary)]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <div className="flex justify-between mb-1">
                      <span>Brightness</span>
                      <span className="tabular-nums">{brightness}%</span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={150}
                      value={brightness}
                      onChange={(e) => setBrightness(Number(e.target.value))}
                      className="w-full accent-[#fe2c55]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <span>Contrast</span>
                      <span className="tabular-nums">{contrast}%</span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={150}
                      value={contrast}
                      onChange={(e) => setContrast(Number(e.target.value))}
                      className="w-full accent-[#fe2c55]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <span>Saturation</span>
                      <span className="tabular-nums">{saturation}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={200}
                      value={saturation}
                      onChange={(e) => setSaturation(Number(e.target.value))}
                      className="w-full accent-[#fe2c55]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
                  <div className="flex items-center gap-1.5">
                    <Crop className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    {(['9:16', '4:5', '1:1', '16:9'] as const).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => setCropAspect(ratio)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                          cropAspect === ratio ? 'bg-[#fe2c55] text-white' : 'bg-[var(--surface-0)]'
                        }`}
                      >
                        {ratio}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRotationDeg((d) => (d + 90) % 360)}
                      className="h-8 px-3 rounded-lg bg-[var(--surface-0)] text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <RotateCw className="w-3.5 h-3.5" /> Rotate ({rotationDeg}°)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFilterPreset('normal');
                        setBrightness(100);
                        setContrast(100);
                        setSaturation(100);
                        setRotationDeg(0);
                        setCropAspect('9:16');
                      }}
                      className="h-8 px-2.5 rounded-lg text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: AUDIO MIXING, SOUND LIBRARY & VOICE-OVER */}
            {editorTab === 'audio' && (
              <div className="space-y-4 p-4 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)]">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold">Selected Sound</p>
                    <p className="text-xs text-[var(--text-muted)] truncate max-w-xs">
                      {soundTitle || 'Original recorded audio'} (starts at {soundStartSec}s)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSoundSheetOpen(true)}
                    className="h-9 px-3.5 rounded-xl bg-[#fe2c55] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Music2 className="w-3.5 h-3.5" /> Browse Sounds
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="flex justify-between mb-1">
                      <span>Original audio</span>
                      <span className="tabular-nums">{originalVolume}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={originalVolume}
                      onChange={(e) => setOriginalVolume(Number(e.target.value))}
                      className="w-full accent-[#fe2c55]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <span>Music / Sound volume</span>
                      <span className="tabular-nums">{musicVolume}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={musicVolume}
                      onChange={(e) => setMusicVolume(Number(e.target.value))}
                      className="w-full accent-[#fe2c55]"
                    />
                  </div>
                </div>

                {/* Real Voice-Over Recorder */}
                <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold">Voice-Over Track</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Record narration directly over your video using your microphone.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void toggleVoiceOverRecording()}
                      className={`h-9 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                        recordingVoice
                          ? 'bg-rose-600 text-white animate-pulse'
                          : 'bg-[var(--surface-0)] border border-[var(--border-subtle)]'
                      }`}
                    >
                      {recordingVoice ? (
                        <>
                          <MicOff className="w-3.5 h-3.5" /> Stop Voice-Over
                        </>
                      ) : (
                        <>
                          <Mic className="w-3.5 h-3.5 text-[#fe2c55]" /> Record Voice-Over
                        </>
                      )}
                    </button>
                  </div>

                  {voiceOverUrl && (
                    <div className="flex items-center gap-2 p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
                      <audio src={voiceOverUrl} controls className="h-8 flex-1" />
                      <button
                        type="button"
                        onClick={() => {
                          URL.revokeObjectURL(voiceOverUrl);
                          setVoiceOverUrl(null);
                          setVoiceOverBlob(null);
                        }}
                        className="p-2 text-rose-500 hover:bg-rose-500/10 rounded-lg"
                        aria-label="Delete voice-over"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: TEXT OVERLAYS, ANIMATIONS, STICKERS, SUBTITLES & COVER IMAGE */}
            {editorTab === 'text' && (
              <div className="space-y-4 p-4 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                      On-video text overlay
                    </label>
                    <input
                      type="text"
                      value={overlayText}
                      onChange={(e) => setOverlayText(e.target.value)}
                      placeholder="Headline on your video..."
                      maxLength={140}
                      className="w-full h-10 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                      Text animation
                    </label>
                    <div className="grid grid-cols-4 gap-1">
                      {TEXT_ANIMATION_OPTIONS.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => setTextAnimation(a.id)}
                          className={`h-10 rounded-xl text-xs font-semibold ${
                            textAnimation === a.id
                              ? 'bg-[#fe2c55] text-white'
                              : 'bg-[var(--surface-0)] border border-[var(--border-subtle)]'
                          }`}
                        >
                          {a.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1.5">
                    Stickers &amp; Emojis
                  </label>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                    {STICKER_OPTIONS.map((em) => (
                      <button
                        key={em || 'none'}
                        type="button"
                        onClick={() => setStickerOverlay(em)}
                        className={`w-10 h-10 rounded-xl text-lg flex items-center justify-center shrink-0 border ${
                          stickerOverlay === em
                            ? 'border-[#fe2c55] bg-[#fe2c55]/15'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-0)]'
                        }`}
                      >
                        {em || <X className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                    Subtitles / Closed captions
                  </label>
                  <textarea
                    rows={2}
                    value={subtitles}
                    onChange={(e) => setSubtitles(e.target.value)}
                    placeholder="Add accessible captions shown on your video..."
                    maxLength={1000}
                    className="w-full rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-2.5 text-sm"
                  />
                </div>

                {/* Custom Cover Frame Picker */}
                {durationSec > 0 && (
                  <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold">Cover thumbnail frame ({formatDurationClock(coverSeekSec)})</span>
                      <button
                        type="button"
                        onClick={() => void captureCustomCoverFrame()}
                        className="h-8 px-3 rounded-lg bg-[#fe2c55] text-white text-xs font-semibold"
                      >
                        Capture Frame
                      </button>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(1, durationSec)}
                      step={0.5}
                      value={coverSeekSec}
                      onChange={(e) => {
                        const sec = Number(e.target.value);
                        setCoverSeekSec(sec);
                        if (editorVideoRef.current) editorVideoRef.current.currentTime = sec;
                      }}
                      className="w-full accent-[#fe2c55]"
                    />
                  </div>
                )}
              </div>
            )}

            {/* TAB 5 (DEFAULT): POST DETAILS, GLOBAL METADATA & PUBLISH */}
            {editorTab === 'post' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => void handleAiAssist()}
                    className="h-9 px-3.5 rounded-xl bg-[#fe2c55]/12 text-[#fe2c55] text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {aiBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    Smart Caption &amp; Hashtags
                  </button>
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => void handleSafetyCheck()}
                    className="h-9 px-3.5 rounded-xl bg-[var(--surface-1)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                    Content Safety Check
                  </button>
                </div>

                {safetyResult && (
                  <div
                    className={`rounded-xl px-3.5 py-2.5 text-xs ${
                      safetyResult.safe
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'bg-[#fe2c55]/12 text-[#fe2c55]'
                    }`}
                  >
                    {safetyResult.summary}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                    Caption &amp; #hashtags
                  </label>
                  <textarea
                    rows={3}
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="Describe your video and add #hashtags so viewers worldwide can find it..."
                    maxLength={500}
                    className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[#fe2c55]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                      Category
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-sm"
                    >
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                      Region / Country
                    </label>
                    <select
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-sm"
                    >
                      <option value="">Worldwide</option>
                      <option value="TZ">Tanzania</option>
                      <option value="KE">Kenya</option>
                      <option value="UG">Uganda</option>
                      <option value="NG">Nigeria</option>
                      <option value="ZA">South Africa</option>
                      <option value="US">United States</option>
                      <option value="GB">United Kingdom</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                      Language
                    </label>
                    <select
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-sm"
                    >
                      <option value="en">English</option>
                      <option value="sw">Swahili</option>
                      <option value="fr">French</option>
                      <option value="ar">Arabic</option>
                      <option value="es">Spanish</option>
                    </select>
                  </div>
                </div>

                {/* Visibility */}
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1.5">
                    Who can watch this video
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'public', label: 'Everyone', icon: Globe },
                        { id: 'followers', label: 'Followers', icon: Users },
                        { id: 'private', label: 'Only me', icon: Lock },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setVisibility(opt.id)}
                          className={`h-10 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                            visibility === opt.id
                              ? 'border-[#fe2c55] bg-[#fe2c55]/10 text-[#fe2c55]'
                              : 'border-[var(--border-subtle)] bg-[var(--surface-1)]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Publish Mode */}
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'published', label: 'Post now' },
                      { id: 'draft', label: 'Save draft' },
                      { id: 'scheduled', label: 'Schedule' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPublishMode(m.id)}
                      className={`h-9 rounded-xl text-xs font-semibold border ${
                        publishMode === m.id
                          ? 'bg-[var(--text-primary)] text-[var(--surface-0)] border-transparent'
                          : 'bg-[var(--surface-1)] border-[var(--border-subtle)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {publishMode === 'scheduled' && (
                  <input
                    type="datetime-local"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    required
                    className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-sm"
                  />
                )}

                {/* Permissions */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  {(
                    [
                      { label: 'Comments', value: allowComments, set: setAllowComments },
                      { label: 'Duet', value: allowDuet, set: setAllowDuet },
                      { label: 'Stitch', value: allowStitch, set: setAllowStitch },
                      { label: 'Download', value: allowDownload, set: setAllowDownload },
                    ] as const
                  ).map((p) => (
                    <label
                      key={p.label}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] cursor-pointer"
                    >
                      <span>{p.label}</span>
                      <input
                        type="checkbox"
                        checked={p.value}
                        onChange={(e) => p.set(e.target.checked)}
                        className="accent-[#fe2c55]"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Primary Submit Button */}
            <button
              type="submit"
              disabled={uploading || !file}
              className="w-full h-12 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {uploadStatus === 'processing'
                      ? 'Processing media...'
                      : uploadStatus === 'publishing'
                      ? 'Publishing permanently...'
                      : `Uploading ${progress}%`}
                  </span>
                </>
              ) : (
                <span>
                  {publishMode === 'draft'
                    ? 'Save Draft to Server'
                    : publishMode === 'scheduled'
                    ? 'Schedule Video'
                    : 'Post Video Worldwide'}
                </span>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Live Upload / Processing / Publishing Status Modal */}
      {uploading && (
        <div className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#16171b] text-white border border-white/10 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold capitalize">
                {uploadStatus === 'processing'
                  ? 'Processing video'
                  : uploadStatus === 'publishing'
                  ? 'Publishing to ARATRADERS'
                  : 'Uploading video'}
              </h3>
              <span className="text-sm font-bold text-[#fe2c55] tabular-nums">{progress}%</span>
            </div>

            <div className="h-2.5 rounded-full bg-white/15 overflow-hidden">
              <div
                style={{ width: `${progress}%` }}
                className="h-full bg-[#fe2c55] transition-all duration-200"
              />
            </div>

            <div className="flex items-center justify-between text-xs text-white/65 tabular-nums">
              <span>
                {uploadInfo
                  ? `${(uploadInfo.uploadedBytes / (1024 * 1024)).toFixed(1)} / ${(
                      uploadInfo.totalBytes /
                      (1024 * 1024)
                    ).toFixed(1)} MB`
                  : 'Preparing secure chunks...'}
              </span>
              <span>
                {uploadInfo && uploadInfo.phase === 'uploading'
                  ? formatTransferSpeed(uploadInfo.speedBytesPerSec)
                  : uploadStatus === 'processing'
                  ? 'Verifying file'
                  : 'Saving record'}
              </span>
            </div>

            {/* Pipeline steps indicator */}
            <div className="grid grid-cols-3 gap-1.5 text-[11px] text-center">
              {(
                [
                  { id: 'uploading', label: '1. Upload' },
                  { id: 'processing', label: '2. Verify' },
                  { id: 'publishing', label: '3. Publish' },
                ] as const
              ).map((step) => {
                const active = uploadStatus === step.id;
                const done =
                  (step.id === 'uploading' &&
                    (uploadStatus === 'processing' || uploadStatus === 'publishing')) ||
                  (step.id === 'processing' && uploadStatus === 'publishing');
                return (
                  <div
                    key={step.id}
                    className={`py-1.5 rounded-lg border ${
                      done
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                        : active
                        ? 'bg-[#fe2c55]/20 border-[#fe2c55]/50 text-white font-semibold'
                        : 'bg-white/5 border-white/10 text-white/45'
                    }`}
                  >
                    {step.label}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => uploadAbortRef.current?.abort()}
              className="w-full h-10 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
            >
              Cancel Upload
            </button>
          </div>
        </div>
      )}

      <SoundLibrarySheet
        open={soundSheetOpen}
        currentUser={currentUser}
        selectedSoundTitle={soundTitle}
        soundStartSec={soundStartSec}
        originalVolume={originalVolume}
        musicVolume={musicVolume}
        onRequireAuth={onRequireAuth}
        onSelectSound={({ soundTitle: t, soundStartSec: st, originalVolume: ov, musicVolume: mv }) => {
          setSoundTitle(t);
          setSoundStartSec(st);
          setOriginalVolume(ov);
          setMusicVolume(mv);
        }}
        onClose={() => setSoundSheetOpen(false)}
      />
    </div>
  );
}
