export function buildFcmMessage(
  token: string,
  title: string,
  body: string,
  data: Record<string, string>,
) {
  return {
    message: {
      token,
      notification: { title, body },
      data,
      apns: {
        headers: {
          "apns-priority": "10",
          "apns-push-type": "alert",
        },
        payload: {
          aps: {
            alert: { title, body },
            sound: "default",
            "mutable-content": 1,
          },
        },
      },
      android: {
        priority: "HIGH",
      },
    },
  };
}
