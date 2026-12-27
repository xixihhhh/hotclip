/** Shared by the offline page and the Node verifier. The two functions below
 * are embedded verbatim in review.html, so keep them pure and self-contained. */
export interface ReviewIdentity {
  index: number;
  id: string | number;
  mediaDigest: string | null;
  clipRevision: string;
  durationSec: number | null;
}

export interface ReviewFeedback {
  verdict: "pending" | "approve" | "revise" | "drop";
  tags: string[];
  notes: { atSec: number | null; text: string }[];
}

export interface ReviewDelivery {
  deliveryId: string;
  clips: ReviewIdentity[];
}

export const REVIEW_TAGS = [
  "Hook too slow", "Trim start", "Trim end", "Caption blocked by safe zone", "Caption typo",
  "Reframe off-center", "Too long", "Switch caption template", "Boost transform score",
];

export function revisionMaterial(clip: {
  id: string | number;
  title: string;
  durationSec: number | null;
  sourceStartSec: number | null;
  sourceEndSec: number | null;
  editDigest: string;
  captions: { startSec: number; endSec: number; text: string }[];
}): string {
  return JSON.stringify([clip.id, clip.title, clip.durationSec, clip.sourceStartSec, clip.sourceEndSec,
    clip.editDigest, clip.captions.map((cue) => [cue.startSec, cue.endSec, cue.text])]);
}

/** Never merge untrusted keys or silently apply a subset of a returned file. */
export function validateReviewFeedback(raw: string, delivery: ReviewDelivery, allowedTags: string[]) {
  if (typeof raw !== "string" || raw.length > 1024 * 1024) throw new Error("Invalid review feedback");
  const value = JSON.parse(raw);
  if (value?.format !== "hotclip-review-feedback" || value.version !== 1 ||
      !delivery.deliveryId || value.deliveryId !== delivery.deliveryId ||
      !Array.isArray(value.clips) || !value.clips.length || value.clips.length > delivery.clips.length) {
    throw new Error("Wrong delivery or invalid review feedback");
  }
  const seen = new Set<number>();
  const clips: Array<Omit<ReviewIdentity, "durationSec"> & ReviewFeedback> = [];
  for (const row of value.clips) {
    const current = delivery.clips[row?.index - 1];
    if (!current || !Number.isSafeInteger(row.index) || current.index !== row.index || current.id !== row.id ||
        seen.has(row.index) || !current.mediaDigest || !/^[a-f0-9]{64}$/.test(current.mediaDigest) ||
        !/^[a-f0-9]{64}$/.test(current.clipRevision) || row.mediaDigest !== current.mediaDigest ||
        row.clipRevision !== current.clipRevision) throw new Error("Review version mismatch");
    seen.add(row.index);
    if (!["pending", "approve", "revise", "drop"].includes(row.verdict) ||
        !Array.isArray(row.tags) || row.tags.length > allowedTags.length ||
        row.tags.some((tag: string) => !allowedTags.includes(tag)) ||
        !Array.isArray(row.notes) || row.notes.length > 500) throw new Error("Invalid review feedback");
    const notes = [];
    for (const note of row.notes) {
      if (typeof note?.text !== "string" || !note.text.trim() || note.text.length > 2000 ||
          (note.atSec !== null && (!Number.isFinite(note.atSec) || note.atSec < 0 ||
            (current.durationSec !== null && note.atSec > current.durationSec + 0.25)))) {
        throw new Error("Invalid review note");
      }
      notes.push({ atSec: note.atSec, text: note.text });
    }
    clips.push({
      index: current.index, id: current.id, mediaDigest: current.mediaDigest, clipRevision: current.clipRevision,
      verdict: row.verdict, tags: [...new Set<string>(row.tags)], notes,
    });
  }
  return { format: "hotclip-review-feedback", version: 1, deliveryId: delivery.deliveryId, clips };
}
