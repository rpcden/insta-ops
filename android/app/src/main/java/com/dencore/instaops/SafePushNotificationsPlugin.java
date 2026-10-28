package com.dencore.instaops;

import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.FirebaseApp;

/**
 * Avoids a process crash when {@code google-services.json} is missing or the Google Services
 * plugin was not applied — stock FCM register() calls FirebaseMessaging.getInstance() synchronously.
 */
@CapacitorPlugin(name = "PushNotifications")
public class SafePushNotificationsPlugin extends PushNotificationsPlugin {

    @Override
    public void register(PluginCall call) {
        if (FirebaseApp.getApps(getContext()).isEmpty()) {
            call.reject("Firebase is not configured for this Android build");
            return;
        }
        super.register(call);
    }
}
