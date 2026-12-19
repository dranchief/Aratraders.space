import { useEffect, useRef, useState } from 'react';
import { Eye, Globe, Loader2, Lock, Music2, Plus, Send, Trash2, Upload, X } from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { PublicUser, StoryItem } from '../types';
import { Avatar } from './Avatar';

interface StoriesBarProps {
  currentUser: PublicUser | null;
  onRequireAuth: () => void;
  onReplyToAuthor: (authorId: string, initialText: string) => void;
  onNotify: (msg: string) => void;
}

const GRADIENTS = [
  'from-[#fe2c55] to-[#7c3aed]',
  'from-sky-500 to-indigo-600',
  'from-emerald-500 to-teal-700',
  'from-amber-500 to-rose-600',
  'from-zinc-800 to-zinc-950',
];

export function StoriesBar({
  currentUser,
  onRequireAuth,
  onReplyToAuthor,
  onNotify,
}: StoriesBarProps) {
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [showViewers, setShowViewers] = useState(false);

  // Create story form
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [textContent, setTextContent] = useState('');
  const [soundTitle, setSoundTitle] = useState('');
  const [bgGradient, setBgGradient] = useState(GRADIENTS[0]);
  const [visibility, setVisibility] = useState<'public' | 'followers'>('public');
  const [submitting, setSubmitting] = useState(false);

  const loadStories = () => {
    api
      .getStories()
      .then((res) => setStories(res.stories))
      .catch(() => {});
  };

  useEffect(() => {
    loadStories();
  }, [currentUser?.id]);

  const activeStory = activeIndex !== null ? stories[activeIndex] || null : null;

  useEffect(() => {
    if (!activeStory || !currentUser || activeStory.hasViewed) return;
    api
      .viewStory(activeStory.id)
      .then((res) => {
        setStories((prev) =>
          prev.map((s) => (s.id === activeStory.id ? { ...s, hasViewed: true, viewsCount: res.viewsCount } : s))
        );
      })
      .catch(() => {});
  }, [activeStory?.id, currentUser]);

  const handleCreateStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!file && !textContent.trim()) {
      onNotify('Add a photo, video, or text for your story.');
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      if (file) fd.append('media', file, file.name);
      fd.append('textContent', textContent.trim());
      fd.append('soundTitle', soundTitle.trim());
      fd.append('bgGradient', bgGradient);
      fd.append('visibility', visibility);
      const res = await api.createStory(fd);
      setStories((prev) => [res.story, ...prev]);
      setFile(null);
      setTextContent('');
      setSoundTitle('');
      setCreateOpen(false);
      onNotify('24-hour story published.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Story upload failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReact = async (emoji: string) => {
    if (!activeStory) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.reactStory(activeStory.id, emoji);
      setStories((prev) =>
        prev.map((s) => (s.id === activeStory.id ? { ...s, reactions: res.reactions } : s))
      );
      onNotify(`Reacted ${emoji}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Reaction failed.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteStory(id);
      setStories((prev) => prev.filter((s) => s.id !== id));
      setActiveIndex(null);
      onNotify('Story removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete story.');
    }
  };

  return (
    <>
      <div className="w-full px-3 py-2.5 flex items-center gap-3 overflow-x-auto no-scrollbar border-b border-[var(--border-subtle)] bg-[var(--surface-0)]/90 backdrop-blur-md">
        <button
          type="button"
          onClick={() => {
            if (!currentUser) onRequireAuth();
            else setCreateOpen(true);
          }}
          className="shrink-0 flex flex-col items-center gap-1 group"
        >
          <div className="relative w-14 h-14 rounded-full bg-[var(--surface-2)] border-2 border-dashed border-[#fe2c55]/70 flex items-center justify-center group-hover:border-[#fe2c55] transition-colors">
            <Plus className="w-5 h-5 text-[#fe2c55]" />
          </div>
          <span className="text-[11px] font-medium text-[var(--text-muted)] max-w-[60px] truncate">
            Add story
          </span>
        </button>

        {stories.map((story, idx) => (
          <button
            key={story.id}
            type="button"
            onClick={() => {
              setActiveIndex(idx);
              setShowViewers(false);
            }}
            className="shrink-0 flex flex-col items-center gap-1"
          >
            <div
              className={`p-[2px] rounded-full ${
                story.hasViewed
                  ? 'bg-zinc-600'
                  : 'bg-gradient-to-tr from-[#fe2c55] via-fuchsia-500 to-amber-400'
              }`}
            >
              <div className="p-[2px] rounded-full bg-[var(--surface-0)]">
                <Avatar src={story.author.avatarUrl} name={story.author.displayName} size="md" />
              </div>
            </div>
            <span className="text-[11px] font-medium text-[var(--text-primary)] max-w-[64px] truncate">
              {story.author.username}
            </span>
          </button>
        ))}

        {stories.length === 0 && (
          <p className="text-xs text-[var(--text-muted)] px-2">
            24h Stories appear here when creators post photos, videos, or text updates.
          </p>
        )}
      </div>

      {/* Create Story Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h2 className="text-base font-bold">Create 24-Hour Story</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[var(--surface-2)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateStory} className="p-5 space-y-4">
              <div
                onClick={() => fileRef.current?.click()}
                className={`rounded-xl border border-dashed border-[var(--border-subtle)] p-5 text-center cursor-pointer bg-gradient-to-br ${bgGradient} text-white`}
              >
                {file ? (
                  <p className="text-sm font-semibold truncate">{file.name}</p>
                ) : (
                  <div className="space-y-1">
                    <Upload className="w-6 h-6 mx-auto" />
                    <p className="text-sm font-semibold">Tap to attach Photo or Video (optional)</p>
                    <p className="text-xs text-white/80">Or leave empty for a styled Text/Music story</p>
                  </div>
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="hidden"
              />

              <textarea
                rows={3}
                value={textContent}
                onChange={(e) => setTextContent(e.target.value)}
                maxLength={280}
                placeholder="Write story text or caption..."
                className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] p-3 text-sm focus:outline-none"
              />

              <div className="relative">
                <Music2 className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={soundTitle}
                  onChange={(e) => setSoundTitle(e.target.value)}
                  maxLength={80}
                  placeholder="Add music / track credit (optional)"
                  className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] pl-9 pr-3 text-sm focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {GRADIENTS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setBgGradient(g)}
                      className={`w-6 h-6 rounded-full bg-gradient-to-br ${g} ${
                        bgGradient === g ? 'ring-2 ring-white scale-110' : 'opacity-75'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setVisibility('public')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 ${
                      visibility === 'public' ? 'bg-[#fe2c55] text-white' : 'bg-[var(--surface-2)] text-[var(--text-muted)]'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" /> Public
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibility('followers')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 ${
                      visibility === 'followers' ? 'bg-[#fe2c55] text-white' : 'bg-[var(--surface-2)] text-[var(--text-muted)]'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" /> Followers
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Share Story (24h)
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Full-Screen Story Viewer */}
      {activeStory && (
        <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-2 sm:p-6">
          <div className="relative w-full max-w-[420px] h-[86dvh] rounded-2xl overflow-hidden bg-zinc-950 border border-zinc-800 flex flex-col">
            {/* Top Header */}
            <div className="absolute top-0 inset-x-0 z-20 p-3 bg-gradient-to-b from-black/80 to-transparent flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar src={activeStory.author.avatarUrl} name={activeStory.author.displayName} size="sm" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">@{activeStory.author.username}</p>
                  <p className="text-[11px] text-zinc-300">{formatRelativeTime(activeStory.createdAt)}</p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {activeStory.isOwner && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowViewers((v) => !v)}
                      className="px-2.5 py-1.5 rounded-lg bg-black/60 text-white text-xs inline-flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" /> {activeStory.viewsCount}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(activeStory.id)}
                      className="p-2 rounded-lg bg-black/60 text-rose-400"
                      aria-label="Delete story"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setActiveIndex(null)}
                  className="p-2 rounded-lg bg-black/60 text-white"
                  aria-label="Close story"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Media or Text Stage */}
            <div
              className={`flex-1 flex items-center justify-center relative ${
                activeStory.type === 'text' ? `bg-gradient-to-br ${activeStory.bgGradient} p-8` : 'bg-black'
              }`}
            >
              {activeStory.type === 'photo' && activeStory.mediaUrl && (
                <img src={activeStory.mediaUrl} alt="Story" className="w-full h-full object-cover" />
              )}
              {activeStory.type === 'video' && activeStory.mediaUrl && (
                <video src={activeStory.mediaUrl} autoPlay loop playsInline controls className="w-full h-full object-cover" />
              )}
              {activeStory.textContent && (
                <p
                  className={`${
                    activeStory.type === 'text'
                      ? 'text-2xl font-bold text-white text-center leading-snug'
                      : 'absolute bottom-20 inset-x-4 text-sm text-white bg-black/60 backdrop-blur-sm rounded-xl p-3'
                  }`}
                >
                  {activeStory.textContent}
                </p>
              )}
              {activeStory.soundTitle && (
                <div className="absolute top-16 left-3 px-3 py-1 rounded-full bg-black/60 text-white text-xs flex items-center gap-1.5">
                  <Music2 className="w-3.5 h-3.5" /> {activeStory.soundTitle}
                </div>
              )}

              {showViewers && activeStory.isOwner && (
                <div className="absolute inset-x-3 bottom-16 max-h-56 overflow-y-auto rounded-xl bg-zinc-900/95 border border-zinc-700 p-3 space-y-2">
                  <p className="text-xs font-bold text-zinc-300">Viewers ({activeStory.viewsCount})</p>
                  {activeStory.viewers.map((v) => (
                    <div key={v.id} className="flex items-center gap-2 text-xs text-white">
                      <Avatar src={v.avatarUrl} name={v.displayName} size="sm" />
                      <span>@{v.username}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Bottom Reactions & Story Reply */}
            <div className="p-3 bg-black/90 border-t border-zinc-800 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {['❤️', '🔥', '😂', '👏', '😮'].map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => void handleReact(emoji)}
                      className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 text-base flex items-center justify-center"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  {activeIndex !== null && activeIndex > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveIndex(activeIndex - 1)}
                      className="px-2.5 py-1 rounded-lg bg-zinc-800 text-xs text-white"
                    >
                      Prev
                    </button>
                  )}
                  {activeIndex !== null && activeIndex < stories.length - 1 && (
                    <button
                      type="button"
                      onClick={() => setActiveIndex(activeIndex + 1)}
                      className="px-2.5 py-1 rounded-lg bg-zinc-800 text-xs text-white"
                    >
                      Next
                    </button>
                  )}
                </div>
              </div>
              {!activeStory.isOwner && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!replyText.trim()) return;
                    if (!currentUser) {
                      onRequireAuth();
                      return;
                    }
                    onReplyToAuthor(activeStory.author.id, `Replied to your story: ${replyText.trim()}`);
                    setReplyText('');
                    setActiveIndex(null);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={`Reply to @${activeStory.author.username}...`}
                    className="flex-1 h-10 rounded-full bg-zinc-900 border border-zinc-700 px-4 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="w-10 h-10 rounded-full bg-[#fe2c55] text-white flex items-center justify-center"
                    aria-label="Send story reply"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
