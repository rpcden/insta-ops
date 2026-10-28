import type { Database } from "@/integrations/supabase/types";

export type NotificationKind = "admin_broadcast" | "signup_request" | "signup_approved" | "signup_rejected";
export type NotificationAudience = "all_active" | "admins" | "managers" | "individual";

type NotificationTables = {
  push_device_tokens: {
    Row: {
      id: string;
      user_id: string;
      token: string;
      platform: string;
      device_key: string;
      invalidated_at: string | null;
      created_at: string;
      updated_at: string;
    };
    Insert: {
      id?: string;
      user_id: string;
      token: string;
      platform: string;
      device_key?: string;
      invalidated_at?: string | null;
      created_at?: string;
      updated_at?: string;
    };
    Update: {
      id?: string;
      user_id?: string;
      token?: string;
      platform?: string;
      device_key?: string;
      invalidated_at?: string | null;
      created_at?: string;
      updated_at?: string;
    };
    Relationships: [];
  };
  notification_broadcasts: {
    Row: {
      id: string;
      created_by: string;
      title: string;
      body: string;
      audience: NotificationAudience;
      audience_user_ids: string[] | null;
      recipient_count: number;
      inbox_created_count: number;
      push_attempted_count: number;
      push_accepted_count: number;
      push_error_count: number;
      last_error: string | null;
      created_at: string;
    };
    Insert: {
      id?: string;
      created_by: string;
      title: string;
      body: string;
      audience: NotificationAudience;
      audience_user_ids?: string[] | null;
      recipient_count?: number;
      inbox_created_count?: number;
      push_attempted_count?: number;
      push_accepted_count?: number;
      push_error_count?: number;
      last_error?: string | null;
      created_at?: string;
    };
    Update: {
      id?: string;
      created_by?: string;
      title?: string;
      body?: string;
      audience?: NotificationAudience;
      audience_user_ids?: string[] | null;
      recipient_count?: number;
      inbox_created_count?: number;
      push_attempted_count?: number;
      push_accepted_count?: number;
      push_error_count?: number;
      last_error?: string | null;
      created_at?: string;
    };
    Relationships: [];
  };
  user_notifications: {
    Row: {
      id: string;
      user_id: string;
      broadcast_id: string | null;
      kind: NotificationKind;
      title: string;
      body: string;
      deep_link: string | null;
      read_at: string | null;
      dedupe_key: string | null;
      created_at: string;
    };
    Insert: {
      id?: string;
      user_id: string;
      broadcast_id?: string | null;
      kind: NotificationKind;
      title: string;
      body: string;
      deep_link?: string | null;
      read_at?: string | null;
      dedupe_key?: string | null;
      created_at?: string;
    };
    Update: {
      id?: string;
      user_id?: string;
      broadcast_id?: string | null;
      kind?: NotificationKind;
      title?: string;
      body?: string;
      deep_link?: string | null;
      read_at?: string | null;
      dedupe_key?: string | null;
      created_at?: string;
    };
    Relationships: [];
  };
  notification_push_attempts: {
    Row: {
      id: string;
      user_notification_id: string | null;
      broadcast_id: string | null;
      device_token_id: string | null;
      user_id: string;
      fcm_status: string;
      fcm_message_id: string | null;
      error_code: string | null;
      error_message: string | null;
      created_at: string;
    };
    Insert: {
      id?: string;
      user_notification_id?: string | null;
      broadcast_id?: string | null;
      device_token_id?: string | null;
      user_id: string;
      fcm_status: string;
      fcm_message_id?: string | null;
      error_code?: string | null;
      error_message?: string | null;
      created_at?: string;
    };
    Update: {
      id?: string;
      user_notification_id?: string | null;
      broadcast_id?: string | null;
      device_token_id?: string | null;
      user_id?: string;
      fcm_status?: string;
      fcm_message_id?: string | null;
      error_code?: string | null;
      error_message?: string | null;
      created_at?: string;
    };
    Relationships: [];
  };
};

export type DatabaseWithNotifications = Database & {
  public: Database["public"] & {
    Tables: Database["public"]["Tables"] & NotificationTables;
    Functions: Database["public"]["Functions"] & {
      register_push_device_token: {
        Args: { _token: string; _platform: string; _device_key?: string };
        Returns: string;
      };
      unregister_push_device_token: {
        Args: { _token?: string; _device_key?: string };
        Returns: undefined;
      };
      create_admin_notification_broadcast: {
        Args: {
          _title: string;
          _body: string;
          _audience: NotificationAudience;
          _user_ids?: string[] | null;
        };
        Returns: { broadcast_id: string; recipient_ids: string[] }[];
      };
      list_my_notifications: {
        Args: { _limit?: number };
        Returns: NotificationTables["user_notifications"]["Row"][];
      };
      mark_notification_read: {
        Args: { _notification_id: string };
        Returns: undefined;
      };
      list_notification_broadcasts_admin: {
        Args: { _limit?: number };
        Returns: NotificationTables["notification_broadcasts"]["Row"][];
      };
      signup_request_reviewer_ids: {
        Args: Record<string, never>;
        Returns: string[];
      };
    };
  };
};
