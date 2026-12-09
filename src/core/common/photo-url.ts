interface WithPhoto {
  id: string;
  photoUpdatedAt: Date | null;
}

// The date in the query lets the browser keep a photo until it changes.
const url = (path: string, at: Date | null) =>
  at ? `/api/v1/${path}/photo?v=${at.getTime()}` : null;

export const userPhotoUrl = (u: WithPhoto) =>
  url(`users/${u.id}`, u.photoUpdatedAt);

export const seniorPhotoUrl = (s: WithPhoto) =>
  url(`seniors/${s.id}`, s.photoUpdatedAt);

/** A companion who chose to appear on the public site, by profile id. */
export const publicCompanionPhotoUrl = (id: string, at: Date | null) =>
  url(`public/companions/${id}`, at);
