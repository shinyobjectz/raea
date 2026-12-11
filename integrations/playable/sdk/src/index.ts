// raea/playable: what a game written for a playable ad uses (integrations/playable/specs/playables.feature PA3). The same TSX renders as a
// video ad with `raea render` (where install() does nothing) and exports as a playable with `raea playable`.
export { install, end, isEnded, network, storeUrl, onAdEvent, type Network, type StoreLinks } from "./network";
export { EndCard, InstallButton, type EndCardProps, type InstallButtonProps } from "./cards";
