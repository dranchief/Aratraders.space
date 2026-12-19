import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Film,
  Globe,
  Loader2,
  Lock,
  Music2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { PublicUser, VideoItem } from '../types';

interface UploadStudioProps {
  currentUser: PublicUser | null;
  remixSource?: { video: VideoItem; mode: 'duet' | 'stitch' } | null;
  onClearRemixSource?: () => void;
  onRequireAuth: () => void;
  onUploaded: (video: VideoItem) => void;
  onNotify?: (msg: string) => void;
}

const FILTER_PRESETS: Array<{ id: string; label: string; css: string }> = [
  { id: 'normal', label: 'Normal', css: 'none' },
  { id: 'beauty', label: 'Beauty Glow', css: 'brightness(1.08) contrast(0.95) saturate(1.12)' },
  { id: 'vivid', label: 'Vivid', css: 'contrast(1.15) saturate(1.35)' },
  { id: 'cinema', label: 'Cinema', css: 'contrast(1.18) saturate(0.88) sepia(0.14)' },
  { id: 'mono', label: 'Noir B&W', css: 'grayscale(1) contrast(1.2)' },
  { id: 'warm', label: 'Sunset', css: 'sepia(0.26) saturate(1.28) brightness(1.04)' },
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
      const seekTime = Math.min(0.5, Math.max(0, (video.duration || 0) * 0.1));
      try {
        video.currentTime = seekTime;
      } catch {
        cleanup();
        resolve({ blob: null, dataUrl: null, durationSec });
      }
    };

    video.onseeked = () => {
      const durationSec = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      try {
        const w = Math.min(720, video.videoWidth || 540);
        const ratio = (video.videoHeight || 960) / (video.videoWidth || 540);
        const h = Math.round(w * ratio);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          resolve({ blob: null, dataUrl: null, durationSec });
          return;
        }
        ctx.drawImage(video, 0, 0, w, h);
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
  });
}

export function UploadStudio({
  currentUser,
  remixSource,
  onClearRemixSource,
  onRequireAuth,
  onUploaded,
  onNotify,
}: UploadStudioProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const [studioMode, setStudioMode] = useState<'upload' | 'camera'>('upload');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraActive, setCameraActive] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [posterBlob, setPosterBlob] = useState<Blob | null>(null);
  const [posterDataUrl, setPosterDataUrl] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState(0);

  // Metadata, Editing & Permissions
  const [caption, setCaption] = useState('');
  const [soundTitle, setSoundTitle] = useState('');
  const [category, setCategory] = useState('General');
  const [categories, setCategories] = useState<string[]>(['General', 'Music', 'Comedy', 'Sports', 'Education', 'Tech', 'Food', 'Travel', 'Gaming', 'Fashion']);
  const [visibility, setVisibility] = useState<'public' | 'followers' | 'private'>('public');
  const [filterPreset, setFilterPreset] = useState('normal');
  const [speedRate, setSpeedRate] = useState(1);
  const [overlayText, setOverlayText] = useState('');
  const [subtitles, setSubtitles] = useState('');
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);
  const [scheduledFor, setScheduledFor] = useState('');
  const [allowDownload, setAllowDownload] = useState(true);
  const [allowDuet, setAllowDuet] = useState(true);
  const [allowStitch, setAllowStitch] = useState(true);
  const [allowComments, setAllowComments] = useState(true);
  const [isSponsored, setIsSponsored] = useState(false);

  // AI & Upload state
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSafetyNote, setAiSafetyNote] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [maxVideoMb, setMaxVideoMb] = useState(100);

  useEffect(() => {
    let active = true;
    api
      .getHealth()
      .then((res) => {
        if (!active) return;
        if (Number.isFinite(res.maxVideoMb) && res.maxVideoMb > 0) setMaxVideoMb(res.maxVideoMb);
        if (Array.isArray(res.categories) && res.categories.length > 0) setCategories(res.categories);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [previewUrl]);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  const stopCamera = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    setCameraActive(false);
    setRecording(false);
  };

  const startCamera = async (nextFacing: 'user' | 'environment' = facingMode) => {
    setError(null);
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing, width: { ideal: 720 }, height: { ideal: 1280 } },
        audio: true,
      });
      cameraStreamRef.current = stream;
      setCameraActive(true);
      setFacingMode(nextFacing);
      window.setTimeout(() => {
        if (cameraVideoRef.current && cameraStreamRef.current) {
          cameraVideoRef.current.srcObject = cameraStreamRef.current;
        }
      }, 60);
    } catch {
      setError('Camera & microphone access was denied. Enable permissions or upload from device.');
    }
  };

  const toggleRecording = () => {
    if (!cameraStreamRef.current) return;
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    recordedChunksRef.current = [];
    setRecordSeconds(0);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus') ? 'video/webm;codecs=vp8,opus' : 'video/webm';
    const rec = new MediaRecorder(cameraStreamRef.current, { mimeType: mime });
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
      const file = new File([blob], `aratraders_cam_${Date.now()}.webm`, { type: 'video/webm' });
      stopCamera();
      setStudioMode('upload');
      void handleSelectFile(file);
    };
    rec.start(500);
    recorderRef.current = rec;
    setRecording(true);
  };

  if (!currentUser) {
    return (
      <div className="max-w-xl mx-auto px-6 py-24 text-center space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] flex items-center justify-center mx-auto">
          <Upload className="w-7 h-7 text-[#fe2c55]" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight">ARATRADERS Creator Studio</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Sign in to record with your camera, apply filters, generate AI captions & hashtags, and publish videos.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="h-12 px-6 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold transition-colors"
        >
          Log in or Sign up
        </button>
      </div>
    );
  }

  const handleSelectFile = async (file: File | null) => {
    setError(null);
    if (!file) return;
    if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)) {
      setError('Unsupported format. Please select an MP4, WebM, or MOV video file.');
      return;
    }
    if (file.size > maxVideoMb * 1024 * 1024) {
      setError(`Video file exceeds the ${maxVideoMb} MB maximum limit.`);
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const nextUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setPreviewUrl(nextUrl);

    const { blob, dataUrl, durationSec: dur } = await captureVideoPoster(file);
    setPosterBlob(blob);
    setPosterDataUrl(dataUrl);
    setDurationSec(dur);
    setTrimStartSec(0);
    setTrimEndSec(dur);
  };

  const clearSelection = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setPosterBlob(null);
    setPosterDataUrl(null);
    setDurationSec(0);
    setProgress(0);
    setError(null);
    setAiSafetyNote(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleAiAssist = async () => {
    setAiBusy(true);
    setError(null);
    try {
      const posterBase64 = posterDataUrl ? posterDataUrl.split(',')[1] || null : null;
      const res = await api.aiVideoAssist({
        topic: caption || selectedFile?.name || 'Short vertical social video',
        existingCaption: caption,
        posterBase64,
        posterMime: posterBase64 ? 'image/jpeg' : null,
      });
      const tagsStr = res.assist.hashtags.map((t) => `#${t}`).join(' ');
      setCaption(`${res.assist.suggestedCaption}${tagsStr ? ` ${tagsStr}` : ''}`.slice(0, 500));
      if (res.assist.category) setCategory(res.assist.category);
      if (res.assist.autoSubtitles) setSubtitles(res.assist.autoSubtitles);
      onNotify?.('ARATRADERS AI generated caption, hashtags & subtitles.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ARATRADERS AI assist unavailable.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleAiSafetyCheck = async () => {
    if (!caption.trim() && !overlayText.trim() && !subtitles.trim()) {
      setError('Add a caption or overlay text first to run AI safety moderation.');
      return;
    }
    setAiBusy(true);
    setError(null);
    try {
      const res = await api.aiModerate(`${caption}\n${overlayText}\n${subtitles}`, 'video');
      setAiSafetyNote(
        `${res.moderation.safe ? 'Passed' : 'Review Recommended'} (Risk ${res.moderation.riskScore}/100): ${res.moderation.summary}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI moderation unavailable.');
    } finally {
      setAiBusy(false);
    }
  };

  const submitVideo = async (saveAsDraft: boolean) => {
    if (!selectedFile || uploading) return;
    setUploading(true);
    setProgress(0);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('video', selectedFile, selectedFile.name);
      if (posterBlob) fd.append('poster', posterBlob, 'poster.jpg');
      fd.append('caption', caption.trim());
      fd.append('soundTitle', soundTitle.trim());
      fd.append('category', category);
      fd.append('visibility', visibility);
      fd.append('durationSec', String(durationSec));
      fd.append('filterPreset', filterPreset);
      fd.append('speedRate', String(speedRate));
      fd.append('overlayText', overlayText.trim());
      fd.append('subtitles', subtitles.trim());
      fd.append('trimStartSec', String(trimStartSec));
      fd.append('trimEndSec', String(trimEndSec));
      fd.append('allowDownload', String(allowDownload));
      fd.append('allowDuet', String(allowDuet));
      fd.append('allowStitch', String(allowStitch));
      fd.append('allowComments', String(allowComments));
      fd.append('isSponsored', String(isSponsored));
      fd.append('saveAsDraft', String(saveAsDraft));
      if (!saveAsDraft && scheduledFor) {
        const ts = new Date(scheduledFor).getTime();
        if (Number.isFinite(ts) && ts > Date.now()) {
          fd.append('scheduledAt', String(ts));
        }
      }
      if (remixSource?.mode === 'duet') fd.append('duetOfVideoId', remixSource.video.id);
      if (remixSource?.mode === 'stitch') fd.append('stitchOfVideoId', remixSource.video.id);

      const res = await api.uploadVideoWithProgress(fd, setProgress);
      clearSelection();
      setCaption('');
      setSoundTitle('');
      setOverlayText('');
      setSubtitles('');
      setScheduledFor('');
      onClearRemixSource?.();
      onUploaded(res.video);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const activeFilterCss = FILTER_PRESETS.find((f) => f.id === filterPreset)?.css || 'none';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 py-6 pb-24 lg:pb-12 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">ARATRADERS Creator Studio</h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Record with camera or upload video, apply filters & overlays, generate AI metadata, or schedule posts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              stopCamera();
              setStudioMode('upload');
            }}
            className={`h-10 px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 ${
              studioMode === 'upload'
                ? 'bg-[#fe2c55] text-white'
                : 'bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[var(--text-muted)]'
            }`}
          >
            <Upload className="w-4 h-4" /> Upload Video
          </button>
          <button
            type="button"
            onClick={() => {
              setStudioMode('camera');
              void startCamera(facingMode);
            }}
            className={`h-10 px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 ${
              studioMode === 'camera'
                ? 'bg-[#fe2c55] text-white'
                : 'bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[var(--text-muted)]'
            }`}
          >
            <Camera className="w-4 h-4" /> Record Camera
          </button>
        </div>
      </div>

      {remixSource && (
        <div className="rounded-xl bg-sky-500/10 border border-sky-500/30 px-4 py-3 flex items-center justify-between text-xs">
          <span>
            Creating a <strong className="uppercase">{remixSource.mode}</strong> with{' '}
            <strong>@{remixSource.video.author.username}</strong>&apos;s video
          </span>
          <button type="button" onClick={onClearRemixSource} className="text-sky-400 font-semibold">
            Cancel
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-[#fe2c55]/12 border border-[#fe2c55]/40 px-4 py-3 text-sm text-[#fe2c55]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* Left Stage: Live Camera Recorder OR Video Preview */}
        <div className="lg:col-span-5 space-y-3">
          {studioMode === 'camera' ? (
            <div className="relative aspect-[9/16] max-h-[560px] w-full mx-auto rounded-2xl overflow-hidden bg-black border border-[var(--border-subtle)]">
              <video
                ref={cameraVideoRef}
                autoPlay
                muted
                playsInline
                style={{ filter: activeFilterCss }}
                className="w-full h-full object-cover"
              />
              {overlayText && (
                <div className="absolute inset-x-4 top-1/3 text-center pointer-events-none">
                  <span className="px-3 py-1.5 rounded-lg bg-black/60 text-white text-sm font-bold">
                    {overlayText}
                  </span>
                </div>
              )}
              <div className="absolute top-3 right-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void startCamera(facingMode === 'user' ? 'environment' : 'user')}
                  className="p-2.5 rounded-full bg-black/65 text-white"
                  title="Switch front/rear camera"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
              {recording && (
                <div className="absolute top-3 left-3 px-3 py-1 rounded-full bg-[#fe2c55] text-white text-xs font-bold tabular-nums">
                  REC 00:{String(recordSeconds).padStart(2, '0')}
                </div>
              )}
              <div className="absolute bottom-5 inset-x-0 flex items-center justify-center">
                <button
                  type="button"
                  disabled={!cameraActive}
                  onClick={toggleRecording}
                  className={`w-16 h-16 rounded-full border-4 border-white flex items-center justify-center transition-transform active:scale-95 ${
                    recording ? 'bg-rose-600' : 'bg-[#fe2c55]'
                  }`}
                  aria-label={recording ? 'Stop recording' : 'Start recording'}
                >
                  {recording ? <Square className="w-6 h-6 text-white fill-white" /> : <span className="w-6 h-6 rounded-full bg-white" />}
                </button>
              </div>
            </div>
          ) : !selectedFile || !previewUrl ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleSelectFile(e.dataTransfer.files?.[0] || null);
              }}
              onClick={() => fileInputRef.current?.click()}
              className="aspect-[9/16] max-h-[540px] w-full mx-auto rounded-2xl border-2 border-dashed border-[var(--border-subtle)] hover:border-[#fe2c55]/70 bg-[var(--surface-1)] p-8 flex flex-col items-center justify-center text-center gap-4 cursor-pointer transition-colors"
            >
              <div className="w-14 h-14 rounded-2xl bg-[var(--surface-2)] flex items-center justify-center">
                <Film className="w-7 h-7 text-[#fe2c55]" />
              </div>
              <div className="space-y-1.5">
                <p className="text-base font-bold">Select video to upload</p>
                <p className="text-xs text-[var(--text-muted)]">or drag & drop MP4, WebM, or MOV</p>
              </div>
              <p className="text-xs text-[var(--text-muted)]">9:16 vertical · Up to {maxVideoMb} MB</p>
              <span className="mt-1 px-5 py-2.5 rounded-xl bg-[#fe2c55] text-white text-sm font-semibold">
                Choose file
              </span>
            </div>
          ) : (
            <div className="relative aspect-[9/16] max-h-[540px] w-full mx-auto rounded-2xl overflow-hidden bg-black border border-[var(--border-subtle)]">
              <video
                src={previewUrl}
                controls
                playsInline
                style={{ filter: activeFilterCss }}
                className="w-full h-full object-cover"
              />
              {overlayText && (
                <div className="absolute inset-x-4 top-1/3 text-center pointer-events-none">
                  <span className="px-3 py-1.5 rounded-lg bg-black/60 text-white text-sm font-bold">
                    {overlayText}
                  </span>
                </div>
              )}
              <button
                type="button"
                onClick={clearSelection}
                disabled={uploading}
                aria-label="Remove video"
                className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/70 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            onChange={(e) => void handleSelectFile(e.target.files?.[0] || null)}
            className="hidden"
          />

          {/* Visual Filters & Beauty Effects Strip */}
          <div className="rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3 space-y-2">
            <p className="text-[11px] font-bold text-[var(--text-muted)] uppercase">Visual Filters & Beauty Effects</p>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {FILTER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setFilterPreset(preset.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                    filterPreset === preset.id
                      ? 'bg-[#fe2c55] text-white'
                      : 'bg-[var(--surface-2)] text-[var(--text-muted)]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Form: AI Studio, Editing, Privacy & Publish */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitVideo(false);
          }}
          className="lg:col-span-7 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 sm:p-6 space-y-5"
        >
          {/* ARATRADERS AI Studio Bar */}
          <div className="rounded-xl bg-[var(--surface-2)]/80 border border-[var(--border-subtle)] p-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#fe2c55]" />
              <span className="text-xs font-bold">ARATRADERS AI Assistant</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleAiAssist()}
                className="h-8 px-3 rounded-lg bg-[#fe2c55] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {aiBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                AI Caption, Hashtags & Subtitles
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleAiSafetyCheck()}
                className="h-8 px-3 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                AI Safety Check
              </button>
            </div>
          </div>

          {aiSafetyNote && (
            <p className="text-xs px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
              {aiSafetyNote}
            </p>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-[var(--text-muted)]">Caption & #Hashtags</label>
              <span className="text-xs text-[var(--text-muted)] tabular-nums">{caption.length} / 500</span>
            </div>
            <textarea
              rows={3}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={500}
              placeholder="Describe your video, mention @friends, and add #hashtags..."
              className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] p-3 text-sm focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                Sound / Music Credit
              </label>
              <div className="relative">
                <Music2 className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={soundTitle}
                  onChange={(e) => setSoundTitle(e.target.value)}
                  maxLength={80}
                  placeholder={`Original sound - @${currentUser.username}`}
                  className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] pl-9 pr-3 text-xs focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3 text-xs focus:outline-none"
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
                On-Screen Text / Emoji Overlay
              </label>
              <input
                type="text"
                value={overlayText}
                onChange={(e) => setOverlayText(e.target.value)}
                maxLength={140}
                placeholder="e.g., Wait until the end! 🔥"
                className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3 text-xs focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                Playback Speed ({speedRate}x) & Schedule
              </label>
              <div className="flex items-center gap-2">
                <select
                  value={speedRate}
                  onChange={(e) => setSpeedRate(Number(e.target.value))}
                  className="h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2.5 text-xs"
                >
                  {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => (
                    <option key={s} value={s}>
                      {s}x
                    </option>
                  ))}
                </select>
                <input
                  type="datetime-local"
                  value={scheduledFor}
                  onChange={(e) => setScheduledFor(e.target.value)}
                  className="flex-1 h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2.5 text-xs"
                />
              </div>
            </div>
          </div>

          {durationSec > 0 && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Trim Start (sec): {trimStartSec}s</label>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, durationSec - 1)}
                  value={trimStartSec}
                  onChange={(e) => setTrimStartSec(Number(e.target.value))}
                  className="w-full accent-[#fe2c55]"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Trim End (sec): {trimEndSec}s</label>
                <input
                  type="range"
                  min={Math.min(durationSec, trimStartSec + 1)}
                  max={durationSec}
                  value={trimEndSec}
                  onChange={(e) => setTrimEndSec(Number(e.target.value))}
                  className="w-full accent-[#fe2c55]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
              Captions / Auto-Subtitles
            </label>
            <textarea
              rows={2}
              value={subtitles}
              onChange={(e) => setSubtitles(e.target.value)}
              maxLength={1000}
              placeholder="Optional closed captions shown on video playback..."
              className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] p-2.5 text-xs focus:outline-none"
            />
          </div>

          {/* Privacy & Creator Permissions */}
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'public', label: 'Everyone', icon: Globe },
                { id: 'followers', label: 'Followers', icon: Users },
                { id: 'private', label: 'Private', icon: Lock },
              ].map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setVisibility(opt.id as typeof visibility)}
                    className={`h-10 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      visibility === opt.id
                        ? 'bg-[#fe2c55]/15 border-[#fe2c55] text-[#fe2c55]'
                        : 'bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-3 text-xs">
              {[
                { label: 'Allow Downloads', checked: allowDownload, set: setAllowDownload },
                { label: 'Allow Duet', checked: allowDuet, set: setAllowDuet },
                { label: 'Allow Stitch', checked: allowStitch, set: setAllowStitch },
                { label: 'Allow Comments', checked: allowComments, set: setAllowComments },
                { label: 'Sponsored / Brand Partner', checked: isSponsored, set: setIsSponsored },
              ].map((t) => (
                <label key={t.label} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={t.checked}
                    onChange={(e) => t.set(e.target.checked)}
                    className="accent-[#fe2c55]"
                  />
                  <span>{t.label}</span>
                </label>
              ))}
            </div>
          </div>

          {uploading && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span>Uploading video...</span>
                <span className="tabular-nums font-bold">{progress}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                <div style={{ width: `${progress}%` }} className="h-full bg-[#fe2c55] transition-all" />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={!selectedFile || uploading}
              onClick={() => void submitVideo(true)}
              className="h-11 px-4 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-bold disabled:opacity-40"
            >
              Save Draft
            </button>
            <button
              type="submit"
              disabled={!selectedFile || uploading}
              className="h-11 px-6 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-2"
            >
              {uploading && <Loader2 className="w-4 h-4 animate-spin" />}
              {uploading ? 'Publishing...' : scheduledFor ? 'Schedule Video' : 'Publish Video'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
