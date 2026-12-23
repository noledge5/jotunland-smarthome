import { onReport, perform, type Message, type Report } from "./engine";

export type News = "ready" | Report;
const send = (news: News) => postMessage(news);

onReport(send);
onmessage = (e: MessageEvent<Message>) => perform(e.data);
// Erst melden, wenn dieser Thread wirklich Bilder bekommt und malen kann – sonst übernimmt die Seite (components/Stage)
requestAnimationFrame(() => new OffscreenCanvas(1, 1).getContext("2d") && new Path2D("M0 0") && send("ready"));
