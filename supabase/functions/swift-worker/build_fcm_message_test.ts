import { assertEquals } from "jsr:@std/assert@1";
import { buildFcmMessage } from "./build_fcm_message.ts";

Deno.test("buildFcmMessage includes aps.alert with matching title and body", () => {
  const title = "좋아요";
  const body = "someone님이 회원님의 게시글을 좋아해요";
  const data = { type: "like", post_id: "1" };

  const msg = buildFcmMessage("fake-token", title, body, data);

  const aps = msg.message.apns.payload.aps;
  assertEquals(aps.alert !== undefined, true);
  assertEquals(aps.alert.title, title);
  assertEquals(aps.alert.body, body);
  assertEquals(msg.message.notification, { title, body });
  assertEquals(msg.message.data, data);
  assertEquals(aps.sound, "default");
  assertEquals(aps["mutable-content"], 1);
});
