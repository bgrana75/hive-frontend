/** Actions that need a logged-in Hive account. Keys of the `Auth.actions` messages. */
export const LOGIN_ACTIONS = ["like", "vote", "tip", "save", "reply", "snap", "follow", "join", "reblog", "crossPost", "post", "uploadImage", "uploadVideo", "editProfile", "govern"] as const;
export type LoginAction = (typeof LOGIN_ACTIONS)[number];

/** Actions that work once logged in. The others show the shared "coming soon" message. */
export const BUILT_ACTIONS: ReadonlySet<LoginAction> = new Set(["like", "vote", "tip", "reply", "snap", "follow", "join", "reblog", "crossPost", "post", "uploadImage", "uploadVideo", "editProfile", "govern"]);
