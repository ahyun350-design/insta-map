"use client";

import { App } from "@capacitor/app";
import { FirebaseMessaging } from "@capacitor-firebase/messaging";
import { Capacitor } from "@capacitor/core";
import { useEffect } from "react";
import { supabase } from "./supabase";
import { stashPushOpenCampaign } from "./pushOpenCampaign";
import { trackAsync } from "./track";

/** 배지 API — 네이티브 플러그인에 포함, 일부 배포의 .d.ts에는 아직 없을 수 있음 */
type FirebaseMessagingWithBadge = typeof FirebaseMessaging & {
  setBadgeCount(options: { badgeCount: number }): Promise<void>;
};

async function saveFcmToken(userId: string, token: string) {
  try {
    const { error } = await supabase.from("users").update({ fcm_token: token }).eq("id", userId);
    if (error) console.error("[push] token 저장 실패", error);
  } catch (e) {
    console.error("[push] token 저장 실패", e);
  }
}

async function clearDeliveredNotificationsQuietly() {
  const fcm = FirebaseMessaging as FirebaseMessagingWithBadge;
  try {
    await fcm.removeAllDeliveredNotifications();
    await fcm.setBadgeCount({ badgeCount: 0 });
  } catch {
    /* 알림 센터 / 앱 아이콘 배지 정리 실패 무시 */
  }
}

function campaignFromData(data: { campaign?: string; type?: string } | undefined): string | null {
  if (data?.campaign && String(data.campaign).trim()) return String(data.campaign).trim();
  if (data?.type && String(data.type).trim()) return String(data.type).trim();
  return null;
}

function hrefForPushData(data: {
  type?: string;
  room_id?: string;
  post_id?: string;
  actor_username?: string;
  campaign?: string;
} | undefined): string | null {
  if (!data?.type) return null;
  if (data.type === "message" && data.room_id) {
    return `/?openChatRoom=${encodeURIComponent(data.room_id)}`;
  }
  if ((data.type === "like" || data.type === "comment") && data.post_id) {
    return `/?postId=${encodeURIComponent(data.post_id)}`;
  }
  if (data.type === "follow" && data.actor_username) {
    return `/profile/${encodeURIComponent(data.actor_username)}`;
  }
  if (data.type === "extract_complete") {
    return "/?tab=saved";
  }
  if (data.type === "extract_share_outcome") {
    return "/?tab=saved&skipReview=1";
  }
  if (data.type === "weekly_nudge") {
    const camp = campaignFromData(data);
    const q = new URLSearchParams({ tab: "saved" });
    if (camp) q.set("campaign", camp);
    return `/?${q.toString()}`;
  }
  return null;
}

export function usePushNotifications(userId: string | undefined) {
  useEffect(() => {
    if (!userId) return;
    if (!Capacitor.isNativePlatform()) return;

    let tokenReceivedListener: { remove: () => void } | undefined;
    let notificationReceivedListener: { remove: () => void } | undefined;
    let notificationActionListener: { remove: () => void } | undefined;
    let appStateListener: { remove: () => void } | undefined;
    let appListenerCancelled = false;

    const init = async () => {
      try {
        // Register tap listener before getToken so cold-start actions are not dropped.
        notificationActionListener = await FirebaseMessaging.addListener(
          "notificationActionPerformed",
          (event) => {
            console.log("[push] 클릭", event.notification?.data);
            const data = event.notification?.data as
              | {
                  type?: string;
                  room_id?: string;
                  post_id?: string;
                  actor_username?: string;
                  campaign?: string;
                }
              | undefined;
            const campaign = campaignFromData(data);
            if (campaign) stashPushOpenCampaign(campaign);

            void (async () => {
              if (campaign) {
                await trackAsync("push_open", { campaign });
              }
              const href = hrefForPushData(data);
              if (href) window.location.href = href;
            })();
          },
        );

        notificationReceivedListener = await FirebaseMessaging.addListener(
          "notificationReceived",
          (event) => {
            const data = event.notification?.data as { type?: string } | undefined;
            if (data?.type === "extract_complete") {
              return;
            }
            console.log("[push] 도착", event.notification);
          },
        );

        const perm = await FirebaseMessaging.requestPermissions();
        if (perm.receive !== "granted") {
          console.log("[push] 권한 거부됨");
          return;
        }

        const { token } = await FirebaseMessaging.getToken();
        if (token) {
          console.log("[push] FCM token 받음");
          await saveFcmToken(userId, token);
        }

        tokenReceivedListener = await FirebaseMessaging.addListener("tokenReceived", async (event) => {
          console.log("[push] FCM token 갱신", event.token);
          if (event.token) await saveFcmToken(userId, event.token);
        });
      } catch (e) {
        console.error("[push] 초기화 실패", e);
      }

      try {
        const fcm = FirebaseMessaging as FirebaseMessagingWithBadge;
        await fcm.removeAllDeliveredNotifications();
        await fcm.setBadgeCount({ badgeCount: 0 });
      } catch {
        /* 앱 최초 진입 시 배지/전달 알림 정리 실패 무시 */
      }
    };

    void init();

    void (async () => {
      const handle = await App.addListener("appStateChange", ({ isActive }) => {
        if (isActive) void clearDeliveredNotificationsQuietly();
      });
      if (appListenerCancelled) {
        handle.remove();
        return;
      }
      appStateListener = handle;
    })();

    return () => {
      appListenerCancelled = true;
      tokenReceivedListener?.remove();
      notificationReceivedListener?.remove();
      notificationActionListener?.remove();
      appStateListener?.remove();
    };
  }, [userId]);
}
