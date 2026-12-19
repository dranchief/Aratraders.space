import { useEffect, useState } from 'react';
import { CornerDownRight, Heart, Loader2, MessageCircle, Send, Trash2, X } from 'lucide-react';
import { api, formatCompactCount, formatRelativeTime } from '../lib/api';
import type { CommentItem, PublicUser, VideoItem } from '../types';
import { Avatar } from './Avatar';

interface CommentsDrawerProps {
  video: VideoItem | null;
  currentUser: PublicUser | null;
  onClose: () => void;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onCommentsCountChange: (videoId: string, newCount: number) => void;
}

export function CommentsDrawer({
  video,
  currentUser,
  onClose,
  onRequireAuth,
  onOpenProfile,
  onCommentsCountChange,
}: CommentsDrawerProps) {
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!video) return;
    let active = true;
    setLoading(true);
    setError(null);
    setReplyTo(null);
    api
      .getComments(video.id)
      .then((res) => {
        if (active) setComments(res.comments);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load comments.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [video?.id]);

  if (!video) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const clean = draft.trim();
    if (!clean || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.addComment(video.id, clean, replyTo?.id || null);
      setComments((prev) => [res.comment, ...prev]);
      setDraft('');
      setReplyTo(null);
      onCommentsCountChange(video.id, res.commentsCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post comment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLikeComment = async (comment: CommentItem) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.toggleCommentLike(video.id, comment.id);
      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id ? { ...c, isLiked: res.liked, likesCount: res.likesCount } : c
        )
      );
    } catch {
      // Ignore transient error
    }
  };

  const handleDelete = async (commentId: string) => {
    try {
      const res = await api.deleteComment(video.id, commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId && c.parentId !== commentId));
      onCommentsCountChange(video.id, res.commentsCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete comment.');
    }
  };

  const rootComments = comments.filter((c) => !c.parentId);
  const repliesByParent = new Map<string, CommentItem[]>();
  for (const c of comments) {
    if (c.parentId) {
      const arr = repliesByParent.get(c.parentId) || [];
      arr.push(c);
      repliesByParent.set(c.parentId, arr);
    }
  }

  const renderComment = (comment: CommentItem, isReply = false) => (
    <div key={comment.id} className={`flex items-start gap-3 ${isReply ? 'ml-9 mt-2.5' : ''}`}>
      <button
        type="button"
        onClick={() => {
          onClose();
          onOpenProfile(comment.author.username);
        }}
        className="shrink-0 mt-0.5"
      >
        <Avatar
          src={comment.author.avatarUrl}
          name={comment.author.displayName}
          size={isReply ? 'xs' : 'sm'}
        />
      </button>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenProfile(comment.author.username);
            }}
            className="font-semibold text-[var(--text-primary)] hover:underline truncate"
          >
            @{comment.author.username}
          </button>
          <span className="text-[var(--text-muted)] shrink-0">
            {formatRelativeTime(comment.createdAt)}
          </span>
        </div>
        <p className="text-sm text-[var(--text-primary)] mt-1 break-words leading-relaxed">
          {comment.text}
        </p>
        <div className="flex items-center gap-4 mt-1.5 text-xs text-[var(--text-muted)]">
          <button
            type="button"
            onClick={() => void handleLikeComment(comment)}
            className={`inline-flex items-center gap-1 hover:text-[#fe2c55] ${
              comment.isLiked ? 'text-[#fe2c55] font-semibold' : ''
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${comment.isLiked ? 'fill-[#fe2c55]' : ''}`} />
            <span className="tabular-nums">{formatCompactCount(comment.likesCount)}</span>
          </button>
          {!isReply && video.allowComments !== false && (
            <button
              type="button"
              onClick={() => {
                if (!currentUser) {
                  onRequireAuth();
                  return;
                }
                setReplyTo(comment);
              }}
              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
            >
              <CornerDownRight className="w-3.5 h-3.5" />
              Reply
            </button>
          )}
        </div>
      </div>
      {comment.canDelete && (
        <button
          type="button"
          onClick={() => void handleDelete(comment.id)}
          aria-label="Delete comment"
          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[#fe2c55] hover:bg-[var(--surface-2)] transition-colors shrink-0"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:items-stretch lg:justify-end bg-black/60 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Comments"
    >
      <div
        className="w-full lg:w-[420px] h-[75dvh] lg:h-full bg-[var(--surface-1)] border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] rounded-t-3xl lg:rounded-none flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-zinc-600/50 rounded-full mx-auto mt-3 mb-1 lg:hidden" />

        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Comments</h3>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">{comments.length}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comments"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <div className="rounded-xl bg-[#fe2c55]/12 border border-[#fe2c55]/40 px-3.5 py-2.5 text-xs text-[#fe2c55]">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-12 flex items-center justify-center text-[var(--text-muted)]">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : rootComments.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <MessageCircle className="w-8 h-8 text-[var(--text-muted)] opacity-50 mx-auto" />
              <p className="text-sm font-medium text-[var(--text-primary)]">No comments yet</p>
              <p className="text-xs text-[var(--text-muted)]">
                Be the first person to comment on this video.
              </p>
            </div>
          ) : (
            rootComments.map((comment) => {
              const replies = repliesByParent.get(comment.id) || [];
              return (
                <div key={comment.id}>
                  {renderComment(comment, false)}
                  {replies.map((reply) => renderComment(reply, true))}
                </div>
              );
            })
          )}
        </div>

        <div className="border-t border-[var(--border-subtle)] bg-[var(--surface-0)] pb-safe">
          {replyTo && (
            <div className="px-4 pt-2.5 flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>
                Replying to <strong className="text-[var(--text-primary)]">@{replyTo.author.username}</strong>
              </span>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                className="text-[#fe2c55] hover:underline"
              >
                Cancel
              </button>
            </div>
          )}
          <form onSubmit={handleSubmit} className="p-3.5 flex items-center gap-2">
            {video.allowComments === false ? (
              <div className="w-full text-center text-xs text-[var(--text-muted)] py-2">
                Comments are turned off for this video.
              </div>
            ) : currentUser ? (
              <>
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={replyTo ? `Reply to @${replyTo.author.username}...` : 'Add a comment...'}
                  maxLength={500}
                  className="flex-1 h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#fe2c55]"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || submitting}
                  aria-label="Send comment"
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onRequireAuth}
                className="w-full h-11 rounded-xl bg-[var(--surface-2)] hover:opacity-90 border border-[var(--border-subtle)] text-sm font-medium text-[var(--text-primary)] transition-colors"
              >
                Log in to write a comment
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
