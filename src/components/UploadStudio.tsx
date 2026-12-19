import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Eye,
  EyeOff,
  Film,
  Gauge,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Music2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Timer,
  Upload,
  Users,
  Wand2,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import { api } from '../lib/api';
import type { PublicUser, VideoItem } from '../types';

interface UploadStudioProps {
  currentUser: PublicUser | null;
  remixSource?: { video: VideoItem; mode: 'duet' | 'stitch' } | null;
  onClearRemixSource?: () => void;
  onClose?: () => void;
  onRequireAuth: () => void;
  onUploaded: (video: VideoItem) => void;
  onNotify?: (msg: string) => void;
}

const FILTER_PRESETS: Array<{ id: string; label: string; css: string; tint: string }> = [
  { id: 'normal', label: 'Normal', css: 'none', tint: 'from-zinc-700 to-zinc-900' },
  {
    id: 'beauty',
    label: 'Beautify',
    css: 'brightness(1.08) contrast(0.95) saturate(1.12)',
    tint: 'from-rose-400 to-pink-600',
  },
  {
    id: 'vivid',
    label: 'Vivid',
    css: 'contrast(1.16) saturate(1.38)',
    tint: 'from-amber-400 to-rose-500',
  },
  {
    id: 'cinema',
    label: 'Cinema',
    css: 'contrast(1.18) saturate(0.88) sepia(0.14)',
    tint: 'from-sky-600 to-indigo-900',
  },
  {
    id: 'mono',
    label: 'Noir B&W',
    css: 'grayscale(1) contrast(1.22)',
    tint: 'from-zinc-400 to-zinc-950',
  },
  {
    id: 'warm',
    label: 'Sunset',
    css: 'sepia(0.26) saturate(1.28) brightness(1.04)',
    tint: 'from-orange-400 to-red-600',
  },
];

async function captureVideoPoster(
  file: File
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
      const durationSec = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      const seekTo = Math.min(1, Math.max(0.1, (video.duration || 1) * 0.15));
      video.currentTime = Number.isFinite(seekTo) ? seekTo : 0;
      video.onseeked = () => {
        try {
          const canvas = document.createElement('canvas');
          const targetW = Math.min(720, video.videoWidth || 540);
          const ratio = video.videoWidth && video.videoHeight ? video.videoHeight / video.videoWidth : 16 / 9;
          canvas.width = targetW;
          canvas.height = Math.round(targetW * ratio);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            cleanup();
            resolve({ blob: null, dataUrl: null, durationSec });
            return;
          }
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
          canvas.toBlob(
            (blob) => {
              cleanup();
              resolve({ blob, dataUrl, durationSec });
            },
            'image/jpeg',
            0.8
          );
        } catch {
          cleanup();
          resolve({ blob: null, dataUrl: null, durationSec });
        }
      };
    };
  });
}

export function UploadStudio({
  currentUser,
  remixSource,
  onClearRemixSource,
  onClose,
  onRequireAuth,
  onUploaded,
  onNotify,
}: UploadStudioProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  const [stage, setStage] = useState<'camera' | 'picker' | 'details'>('camera');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [flashOn, setFlashOn] = useState(false);
  const [timerSec, setTimerSec] = useState<0 | 3 | 10>(0);
  const [countdown, setCountdown] = useState<number>(0);
  const [durationCap, setDurationCap] = useState<'3m' | '60s' | '15s' | 'photo'>('60s');
  const [recording, setRecording] = useState(false);
  const [recordedSeconds, setRecordedSeconds] = useState(0);
  const [showEffectsBar, setShowEffectsBar] = useState(false);
  const [soundSheetOpen, setSoundSheetOpen] = useState(false);

  // Dark Media Picker state (Screenshot 155915)
  const [pickerTab, setPickerTab] = useState<'all' | 'videos' | 'photos'>('all');
  const [showFileSize, setShowFileSize] = useState(true);
  const [selectMultiple, setSelectMultiple] = useState(false);
  const [pickedFiles, setPickedFiles] = useState<Array<{ file: File; url: string }>>([]);

  // Selected video & post metadata
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [posterBlob, setPosterBlob] = useState<Blob | null>(null);
  const [posterDataUrl, setPosterDataUrl] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState(0);

  const [caption, setCaption] = useState(
    remixSource ? `${remixSource.mode === 'duet' ? '#duet' : '#stitch'} with @${remixSource.video.author.username} ` : ''
  );
  const [soundTitle, setSoundTitle] = useState(
    remixSource ? remixSource.video.soundTitle : ''
  );
  const [category, setCategory] = useState('General');
  const [categories, setCategories] = useState<string[]>(['General', 'Music', 'Comedy', 'Sports', 'Education', 'Tech']);
  const [filterPreset, setFilterPreset] = useState('normal');
  const [speedRate, setSpeedRate] = useState(1);
  const [overlayText, setOverlayText] = useState('');
  const [subtitles, setSubtitles] = useState('');
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);
  const [visibility, setVisibility] = useState<'public' | 'followers' | 'private'>('public');
  const [publishMode, setPublishMode] = useState<'published' | 'draft' | 'scheduled'>('published');
  const [scheduledDate, setScheduledDate] = useState('');
  const [allowComments, setAllowComments] = useState(true);
  const [allowDuet, setAllowDuet] = useState(true);
  const [allowStitch, setAllowStitch] = useState(true);
  const [allowDownload, setAllowDownload] = useState(true);

  const [maxVideoMb, setMaxVideoMb] = useState(100);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [aiBusy, setAiBusy] = useState(false);
  const [safetyResult, setSafetyResult] = useState<{ safe: boolean; summary: string } | null>(null);

  useEffect(() => {
    api
      .getHealth()
      .then((res) => {
        if (res.maxVideoMb) setMaxVideoMb(res.maxVideoMb);
        if (res.categories?.length) setCategories(res.categories);
      })
      .catch(() => {});
  }, []);

  const stopCamera = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    setRecording(false);
  };

  // Auto-start live camera preview when in Camera stage
  useEffect(() => {
    if (stage !== 'camera') {
      stopCamera();
      return;
    }
    let cancelled = false;
    setCameraError(null);
    navigator.mediaDevices
      ?.getUserMedia({
        video: { facingMode, width: { ideal: 720 }, height: { ideal: 1280 } },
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
      .catch(() => {
        if (!cancelled) {
          setCameraError('Camera access is unavailable or blocked. Tap Upload to pick a video from your device.');
        }
      });

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [stage, facingMode]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      pickedFiles.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);

  const selectVideoFile = async (selected: File) => {
    setError(null);
    if (selected.size > maxVideoMb * 1024 * 1024) {
      setError(`File exceeds ${maxVideoMb} MB limit.`);
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const nextUrl = URL.createObjectURL(selected);
    setFile(selected);
    setPreviewUrl(nextUrl);
    setStage('details');
    const captured = await captureVideoPoster(selected);
    setPosterBlob(captured.blob);
    setPosterDataUrl(captured.dataUrl);
    setDurationSec(captured.durationSec);
    setTrimStartSec(0);
    setTrimEndSec(captured.durationSec);
  };

  const beginRecording = () => {
    const stream = cameraStreamRef.current;
    if (!stream) {
      setStage('picker');
      return;
    }
    if (durationCap === 'photo') {
      // Snap photo and create 24h photo story directly or open details
      const v = cameraVideoRef.current;
      if (!v) return;
      const canvas = document.createElement('canvas');
      canvas.width = v.videoWidth || 720;
      canvas.height = v.videoHeight || 1280;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.filter = FILTER_PRESETS.find((f) => f.id === filterPreset)?.css || 'none';
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(async (blob) => {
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
      }, 'image/jpeg', 0.88);
      return;
    }

    const maxSec = durationCap === '15s' ? 15 : durationCap === '60s' ? 60 : 180;
    recordChunksRef.current = [];
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
      ? 'video/webm;codecs=vp8,opus'
      : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    recorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(recordChunksRef.current, { type: 'video/webm' });
      if (blob.size > 0) {
        const recFile = new File([blob], `aratraders-${Date.now()}.webm`, { type: 'video/webm' });
        void selectVideoFile(recFile);
      }
    };

    recorder.start(300);
    setRecording(true);
    setRecordedSeconds(0);
    recordTimerRef.current = window.setInterval(() => {
      setRecordedSeconds((prev) => {
        const next = prev + 1;
        if (next >= maxSec) {
          stopRecording();
        }
        return next;
      });
    }, 1000);
  };

  const stopRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const handleShutterPress = () => {
    if (recording) {
      stopRecording();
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

  const toggleFlash = async () => {
    const next = !flashOn;
    setFlashOn(next);
    const track = cameraStreamRef.current?.getVideoTracks()[0];
    if (track && 'applyConstraints' in track) {
      try {
        await track.applyConstraints({
          advanced: [{ torch: next } as MediaTrackConstraintSet],
        });
      } catch {
        // Fallback screen-flash lighting on front cam
      }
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
        // Post image directly to 24h story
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
      onNotify?.('ARATRADERS AI generated caption, hashtags & subtitles.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'AI assist unavailable.');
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

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!file) {
      setError('Record or choose a video first.');
      return;
    }
    setUploading(true);
    setProgress(5);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('video', file, file.name);
      if (posterBlob) fd.append('poster', posterBlob, 'poster.jpg');
      fd.append('caption', caption.trim());
      fd.append('soundTitle', soundTitle.trim() || `Original sound - @${currentUser.username}`);
      fd.append('category', category);
      fd.append('durationSec', String(durationSec));
      fd.append('visibility', visibility);
      fd.append('status', publishMode);
      if (publishMode === 'scheduled' && scheduledDate) {
        fd.append('scheduledAt', String(new Date(scheduledDate).getTime()));
      }
      fd.append('filterPreset', filterPreset);
      fd.append('speedRate', String(speedRate));
      fd.append('overlayText', overlayText.trim());
      fd.append('subtitles', subtitles.trim());
      fd.append('trimStartSec', String(trimStartSec));
      fd.append('trimEndSec', String(trimEndSec));
      fd.append('allowComments', String(allowComments));
      fd.append('allowDuet', String(allowDuet));
      fd.append('allowStitch', String(allowStitch));
      fd.append('allowDownload', String(allowDownload));
      if (remixSource?.mode === 'duet') fd.append('duetOfVideoId', remixSource.video.id);
      if (remixSource?.mode === 'stitch') fd.append('stitchOfVideoId', remixSource.video.id);

      const res = await api.uploadVideoWithProgress(fd, (pct) => setProgress(pct));
      onUploaded(res.video);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const activeFilterCss = FILTER_PRESETS.find((f) => f.id === filterPreset)?.css || 'none';

  // ── STAGE 1: FULL-SCREEN TIKTOK CAMERA (Matching Screenshot 155904) ─────────
  if (stage === 'camera') {
    return (
      <div className="fixed inset-0 lg:left-[244px] z-40 bg-black text-white flex items-center justify-center">
        <div className="relative w-full h-full lg:max-w-[460px] lg:h-[94dvh] lg:rounded-3xl overflow-hidden bg-zinc-950">
          {/* Live Camera Video */}
          <video
            ref={cameraVideoRef}
            autoPlay
            muted
            playsInline
            style={{ filter: activeFilterCss }}
            className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
          />

          {/* Soft screen flash illumination on front camera */}
          {flashOn && facingMode === 'user' && (
            <div className="pointer-events-none absolute inset-0 ring-[24px] ring-white/40" />
          )}

          {/* Camera Error / Fallback */}
          {cameraError && (
            <div className="absolute inset-0 bg-zinc-950/90 flex flex-col items-center justify-center p-8 text-center gap-4">
              <Camera className="w-12 h-12 text-white/40" />
              <p className="text-sm text-white/75 max-w-xs">{cameraError}</p>
              <button
                type="button"
                onClick={() => setStage('picker')}
                className="h-11 px-6 rounded-full bg-[#fe2c55] text-white text-sm font-semibold"
              >
                Upload from device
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

          {/* Recording timer badge */}
          {recording && (
            <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-[#fe2c55] text-white text-xs font-bold tabular-nums">
              REC {Math.floor(recordedSeconds / 60)}:
              {String(recordedSeconds % 60).padStart(2, '0')}
            </div>
          )}

          {/* Remix source banner */}
          {remixSource && (
            <div className="absolute top-16 left-3 z-20 px-3 py-1 rounded-full bg-black/65 text-[11px] text-white flex items-center gap-1.5">
              <span className="capitalize font-semibold">{remixSource.mode}</span>
              <span>@{remixSource.video.author.username}</span>
              {onClearRemixSource && (
                <button type="button" onClick={onClearRemixSource}>
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Top Bar: X (left), Sounds pill (center) */}
          <div className="absolute top-0 inset-x-0 z-20 p-3.5 flex items-center justify-between">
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
              className="h-9 px-4 rounded-full bg-black/50 backdrop-blur-md text-white text-xs font-semibold inline-flex items-center gap-1.5 max-w-[200px]"
            >
              <Music2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{soundTitle || 'Sounds'}</span>
            </button>

            <div className="w-11" />
          </div>

          {/* Right Vertical Camera Tools Rail (matching Screenshot 155904) */}
          <div className="absolute right-2.5 top-16 z-20 flex flex-col items-center gap-4 text-[11px] font-medium text-white drop-shadow">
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
              onClick={() => void toggleFlash()}
              className="flex flex-col items-center gap-0.5 min-w-[44px]"
            >
              {flashOn ? <Zap className="w-6 h-6 text-amber-300" /> : <ZapOff className="w-6 h-6" />}
              <span>{flashOn ? 'On' : 'Off'}</span>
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
              <span>Beautify</span>
            </button>
          </div>

          {/* Bottom Controls Overlay */}
          <div className="absolute inset-x-0 bottom-0 z-20 pb-7 pt-10 px-5 bg-gradient-to-t from-black/85 via-black/40 to-transparent space-y-4">
            {/* Optional Filters/Effects Strip */}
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
                        : 'bg-black/50 text-white border-white/25'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            {/* Mode & Duration Selector: 3m | 60s | 15s | Photo */}
            <div className="flex items-center justify-center gap-4 text-xs font-semibold">
              {(
                [
                  { id: '3m', label: '3m' },
                  { id: '60s', label: '60s' },
                  { id: '15s', label: '15s' },
                  { id: 'photo', label: 'Photo' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={recording}
                  onClick={() => setDurationCap(opt.id)}
                  className={`px-3 py-1 rounded-full transition-colors ${
                    durationCap === opt.id
                      ? 'bg-white text-black'
                      : 'text-white/75 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Bottom 3-Slot Row: Effects | Big Shutter | Upload */}
            <div className="flex items-center justify-around">
              <button
                type="button"
                onClick={() => setShowEffectsBar((e) => !e)}
                className="flex flex-col items-center gap-1 min-w-[56px]"
              >
                <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#fe2c55] to-amber-500 flex items-center justify-center shadow">
                  <Sparkles className="w-5 h-5 text-white" />
                </span>
                <span className="text-[11px] font-medium text-white">Effects</span>
              </button>

              <button
                type="button"
                onClick={handleShutterPress}
                aria-label={recording ? 'Stop recording' : 'Start recording'}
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

              <button
                type="button"
                onClick={() => setStage('picker')}
                className="flex flex-col items-center gap-1 min-w-[56px]"
              >
                <span className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center">
                  <ImageIcon className="w-5 h-5 text-white" />
                </span>
                <span className="text-[11px] font-medium text-white">Upload</span>
              </button>
            </div>
          </div>

          {/* Sound Picker Sheet */}
          {soundSheetOpen && (
            <div
              className="absolute inset-0 z-30 bg-black/70 flex items-end"
              onClick={() => setSoundSheetOpen(false)}
            >
              <div
                className="w-full rounded-t-3xl bg-[#16171b] p-5 space-y-3 border-t border-white/10"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-white">Sound title</h4>
                  <button type="button" onClick={() => setSoundSheetOpen(false)}>
                    <X className="w-4 h-4 text-white/60" />
                  </button>
                </div>
                <input
                  type="text"
                  value={soundTitle}
                  onChange={(e) => setSoundTitle(e.target.value)}
                  placeholder="Enter track or original sound name..."
                  maxLength={90}
                  className="w-full h-11 rounded-xl bg-white/10 border border-white/15 px-3.5 text-sm text-white"
                />
                <button
                  type="button"
                  onClick={() => setSoundSheetOpen(false)}
                  className="w-full h-10 rounded-xl bg-[#fe2c55] text-white text-sm font-semibold"
                >
                  Apply Sound
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── STAGE 2: DARK TIKTOK MEDIA PICKER (Matching Screenshot 155915) ──────────
  if (stage === 'picker') {
    const filteredPicked = pickedFiles.filter((p) => {
      if (pickerTab === 'videos') return p.file.type.startsWith('video/');
      if (pickerTab === 'photos') return p.file.type.startsWith('image/');
      return true;
    });

    return (
      <div className="fixed inset-0 lg:left-[244px] z-40 bg-black text-white flex flex-col">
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
            {/* Large Camera Shortcut Card */}
            <button
              type="button"
              onClick={() => setStage('camera')}
              className="w-full h-24 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 flex flex-col items-center justify-center gap-1.5 transition-colors"
            >
              <Camera className="w-6 h-6 text-white" />
              <span className="text-sm font-semibold">Camera</span>
            </button>

            {/* Effects Horizontal Strip */}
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
                  <span className="text-[10px] font-bold text-white drop-shadow">
                    {preset.label}
                  </span>
                </button>
              ))}
            </div>

            {/* Filter Header Row + File Size Toggle */}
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

            {/* Tabs: All | Videos | Photos */}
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

          {/* Hidden native input */}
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

          {/* Grid Body */}
          <div className="flex-1 overflow-y-auto p-3">
            {filteredPicked.length === 0 ? (
              <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center gap-4 px-6">
                <Film className="w-10 h-10 text-white/35" />
                <p className="text-sm text-white/70 max-w-xs">
                  Choose real videos (up to {maxVideoMb} MB) or photos directly from your phone or computer.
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
                {filteredPicked.map((item, idx) => (
                  <button
                    key={`${item.file.name}_${idx}`}
                    type="button"
                    onClick={() => {
                      if (item.file.type.startsWith('video/')) {
                        void selectVideoFile(item.file);
                      } else {
                        handleFilesFromDevice(null);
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
                      <img
                        src={item.url}
                        alt={item.file.name}
                        className="w-full h-full object-cover"
                      />
                    )}
                    {showFileSize && (
                      <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-semibold tabular-nums">
                        {(item.file.size / (1024 * 1024)).toFixed(1)} MB
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Bottom Bar: Select multiple */}
          <div className="p-4 border-t border-white/10 flex items-center justify-between pb-safe">
            <button
              type="button"
              onClick={() => setSelectMultiple((s) => !s)}
              className="inline-flex items-center gap-2 text-sm text-white"
            >
              <span
                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                  selectMultiple ? 'bg-[#fe2c55] border-[#fe2c55]' : 'border-white/60'
                }`}
              >
                {selectMultiple && <Check className="w-3 h-3 text-white" />}
              </span>
              Select multiple
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-5 rounded-full bg-[#fe2c55] text-white text-xs font-semibold"
            >
              Choose file
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── STAGE 3: POST DETAILS, AI ASSIST & PUBLISH ──────────────────────────────
  return (
    <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] pb-24 lg:pb-12">
      <div className="max-w-4xl mx-auto px-4 py-4 space-y-5">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
          <button
            type="button"
            onClick={() => setStage('camera')}
            className="min-h-[40px] inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]"
          >
            <ArrowLeft className="w-5 h-5" /> Back
          </button>
          <h1 className="text-base font-bold">Post video</h1>
          <div className="w-14" />
        </div>

        {error && (
          <div className="rounded-xl bg-[#fe2c55]/12 border border-[#fe2c55]/40 px-4 py-3 text-xs text-[#fe2c55]">
            {error}
          </div>
        )}

        <form onSubmit={handlePublish} className="grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Preview Column */}
          <div className="md:col-span-5 space-y-3">
            <div className="relative aspect-[9/16] max-h-[480px] mx-auto rounded-2xl overflow-hidden bg-black border border-[var(--border-subtle)]">
              {previewUrl && (
                <video
                  src={previewUrl}
                  controls
                  playsInline
                  style={{ filter: activeFilterCss }}
                  className="w-full h-full object-cover"
                />
              )}
              {overlayText && (
                <div className="pointer-events-none absolute top-10 inset-x-4 flex justify-center">
                  <span className="px-3 py-1 rounded-lg bg-black/65 text-white text-xs font-bold">
                    {overlayText}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {FILTER_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setFilterPreset(p.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                    filterPreset === p.id
                      ? 'bg-[#fe2c55] text-white'
                      : 'bg-[var(--surface-1)] text-[var(--text-primary)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Form Controls Column */}
          <div className="md:col-span-7 space-y-4">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleAiAssist()}
                className="h-9 px-3.5 rounded-xl bg-[#fe2c55]/12 text-[#fe2c55] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {aiBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                AI Caption & Hashtags
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleSafetyCheck()}
                className="h-9 px-3.5 rounded-xl bg-[var(--surface-1)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                AI Safety Check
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
                Caption & #hashtags
              </label>
              <textarea
                rows={3}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Describe your video and add #hashtags..."
                maxLength={500}
                className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[#fe2c55]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                  Sound title
                </label>
                <input
                  type="text"
                  value={soundTitle}
                  onChange={(e) => setSoundTitle(e.target.value)}
                  placeholder="Original sound"
                  maxLength={90}
                  className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-sm"
                />
              </div>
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
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                  Text overlay (optional)
                </label>
                <input
                  type="text"
                  value={overlayText}
                  onChange={(e) => setOverlayText(e.target.value)}
                  placeholder="Text on video..."
                  maxLength={80}
                  className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                  Subtitles / Captions
                </label>
                <input
                  type="text"
                  value={subtitles}
                  onChange={(e) => setSubtitles(e.target.value)}
                  placeholder="Closed captions..."
                  maxLength={300}
                  className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-sm"
                />
              </div>
            </div>

            {durationSec > 1 && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">
                    Trim start ({trimStartSec}s)
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, trimEndSec - 1)}
                    value={trimStartSec}
                    onChange={(e) => setTrimStartSec(Number(e.target.value))}
                    className="w-full accent-[#fe2c55]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">
                    Trim end ({trimEndSec}s)
                  </label>
                  <input
                    type="range"
                    min={trimStartSec + 1}
                    max={durationSec}
                    value={trimEndSec}
                    onChange={(e) => setTrimEndSec(Number(e.target.value))}
                    className="w-full accent-[#fe2c55]"
                  />
                </div>
              </div>
            )}

            {/* Visibility */}
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'public', label: 'Everyone', icon: Globe },
                  { id: 'followers', label: 'Followers', icon: Users },
                  { id: 'private', label: 'Only me', icon: Lock },
                ] as const
              ).map((v) => {
                const Icon = v.icon;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setVisibility(v.id)}
                    className={`h-10 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                      visibility === v.id
                        ? 'border-[#fe2c55] bg-[#fe2c55]/10 text-[#fe2c55]'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {v.label}
                  </button>
                );
              })}
            </div>

            {/* Creator permissions */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              {[
                { label: 'Comments', value: allowComments, set: setAllowComments },
                { label: 'Duet', value: allowDuet, set: setAllowDuet },
                { label: 'Stitch', value: allowStitch, set: setAllowStitch },
                { label: 'Download', value: allowDownload, set: setAllowDownload },
              ].map((perm) => (
                <label
                  key={perm.label}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--surface-1)] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={perm.value}
                    onChange={(e) => perm.set(e.target.checked)}
                    className="accent-[#fe2c55]"
                  />
                  <span>{perm.label}</span>
                </label>
              ))}
            </div>

            {/* Publish Mode */}
            <div className="flex flex-wrap items-center gap-2">
              {(['published', 'draft', 'scheduled'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPublishMode(m)}
                  className={`h-9 px-3.5 rounded-xl text-xs font-semibold capitalize ${
                    publishMode === m
                      ? 'bg-[var(--text-primary)] text-[var(--surface-0)]'
                      : 'bg-[var(--surface-1)] text-[var(--text-muted)]'
                  }`}
                >
                  {m === 'published' ? 'Post now' : m}
                </button>
              ))}
              {publishMode === 'scheduled' && (
                <input
                  type="datetime-local"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className="h-9 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-2.5 text-xs"
                />
              )}
            </div>

            {uploading && (
              <div className="space-y-1">
                <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <div
                    style={{ width: `${progress}%` }}
                    className="h-full bg-[#fe2c55] transition-all"
                  />
                </div>
                <p className="text-xs text-[var(--text-muted)] tabular-nums">
                  Uploading... {progress}%
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={uploading}
              className="w-full h-12 rounded-full bg-[#fe2c55] hover:bg-[#e8264d] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              {uploading && <Loader2 className="w-4 h-4 animate-spin" />}
              {publishMode === 'published'
                ? 'Post'
                : publishMode === 'draft'
                ? 'Save Draft'
                : 'Schedule Video'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
