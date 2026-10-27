export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      account_statuses: {
        Row: {
          color: string | null
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          slug: string
          sort_order: number
        }
        Insert: {
          color?: string | null
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          slug: string
          sort_order?: number
        }
        Update: {
          color?: string | null
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      ads_statuses: {
        Row: {
          color: string | null
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          slug: string
          sort_order: number
        }
        Insert: {
          color?: string | null
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          slug: string
          sort_order?: number
        }
        Update: {
          color?: string | null
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      activity_logs: {
        Row: {
          account_id: string | null
          changed_by: string | null
          created_at: string
          field: string
          id: string
          new_value: string | null
          old_value: string | null
        }
        Insert: {
          account_id?: string | null
          changed_by?: string | null
          created_at?: string
          field: string
          id?: string
          new_value?: string | null
          old_value?: string | null
        }
        Update: {
          account_id?: string | null
          changed_by?: string | null
          created_at?: string
          field?: string
          id?: string
          new_value?: string | null
          old_value?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_logs_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "ig_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_logs_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      funding_requests: {
        Row: {
          account_id: string
          amount: number
          created_at: string
          handled_at: string | null
          handled_by: string | null
          id: string
          reason: string
          requested_by: string
          status: Database["public"]["Enums"]["request_status"]
        }
        Insert: {
          account_id: string
          amount: number
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          reason: string
          requested_by: string
          status?: Database["public"]["Enums"]["request_status"]
        }
        Update: {
          account_id?: string
          amount?: number
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          reason?: string
          requested_by?: string
          status?: Database["public"]["Enums"]["request_status"]
        }
        Relationships: [
          {
            foreignKeyName: "funding_requests_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "ig_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "funding_requests_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "funding_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ig_accounts: {
        Row: {
          account_manager_id: string | null
          account_status: Database["public"]["Enums"]["account_status"]
          account_status_id: string | null
          ads_manager_id: string | null
          ads_status: Database["public"]["Enums"]["ads_status"]
          ads_status_id: string | null
          archived_at: string | null
          archived_by: string | null
          created_at: string
          employee_id: string | null
          error_description: string
          funding_status: Database["public"]["Enums"]["funding_status"]
          id: string
          internal_id: string
          notes: string
          profile_url: string | null
          team_id: string | null
          team_leader_id: string | null
          updated_at: string
          updated_by: string | null
          username: string
          username_normalized: string | null
        }
        Insert: {
          account_manager_id?: string | null
          account_status?: Database["public"]["Enums"]["account_status"]
          account_status_id?: string | null
          ads_manager_id?: string | null
          ads_status?: Database["public"]["Enums"]["ads_status"]
          ads_status_id?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          employee_id?: string | null
          error_description?: string
          funding_status?: Database["public"]["Enums"]["funding_status"]
          id?: string
          internal_id: string
          notes?: string
          profile_url?: string | null
          team_id?: string | null
          team_leader_id?: string | null
          updated_at?: string
          updated_by?: string | null
          username: string
          username_normalized?: string | null
        }
        Update: {
          account_manager_id?: string | null
          account_status?: Database["public"]["Enums"]["account_status"]
          account_status_id?: string | null
          ads_manager_id?: string | null
          ads_status?: Database["public"]["Enums"]["ads_status"]
          ads_status_id?: string | null
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          employee_id?: string | null
          error_description?: string
          funding_status?: Database["public"]["Enums"]["funding_status"]
          id?: string
          internal_id?: string
          notes?: string
          profile_url?: string | null
          team_id?: string | null
          team_leader_id?: string | null
          updated_at?: string
          updated_by?: string | null
          username?: string
          username_normalized?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ig_accounts_account_manager_id_fkey"
            columns: ["account_manager_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ig_accounts_ads_manager_id_fkey"
            columns: ["ads_manager_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ig_accounts_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ig_accounts_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ig_accounts_team_leader_id_fkey"
            columns: ["team_leader_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ig_accounts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string
          id: string
          team_id: string | null
        }
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string
          id: string
          team_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_permissions: {
        Row: {
          can_change_account_status: boolean
          can_change_ads_status: boolean
          can_edit_notes: boolean
          can_reveal_credentials: boolean
          updated_at: string
          updated_by: string | null
          user_id: string
        }
        Insert: {
          can_change_account_status?: boolean
          can_change_ads_status?: boolean
          can_edit_notes?: boolean
          can_reveal_credentials?: boolean
          updated_at?: string
          updated_by?: string | null
          user_id: string
        }
        Update: {
          can_change_account_status?: boolean
          can_change_ads_status?: boolean
          can_edit_notes?: boolean
          can_reveal_credentials?: boolean
          updated_at?: string
          updated_by?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_permissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      manager_permissions: {
        Row: {
          can_assign_employees: boolean
          can_bulk_edit: boolean
          can_change_account_status: boolean
          can_change_ads_status: boolean
          can_create_accounts: boolean
          can_bulk_create_accounts: boolean
          can_edit_account_fields: boolean
          can_edit_notes: boolean
          can_export_data: boolean
          can_reveal_credentials: boolean
          can_set_credentials: boolean
          can_view_account_details: boolean
          can_view_activity: boolean
          can_view_inventory: boolean
          can_view_reports: boolean
          can_manage_account_statuses: boolean
          can_manage_ads_statuses: boolean
          can_manage_signup_requests: boolean
          updated_at: string
          updated_by: string | null
          user_id: string
        }
        Insert: {
          can_assign_employees?: boolean
          can_bulk_edit?: boolean
          can_change_account_status?: boolean
          can_change_ads_status?: boolean
          can_create_accounts?: boolean
          can_bulk_create_accounts?: boolean
          can_edit_account_fields?: boolean
          can_edit_notes?: boolean
          can_export_data?: boolean
          can_reveal_credentials?: boolean
          can_set_credentials?: boolean
          can_view_account_details?: boolean
          can_view_activity?: boolean
          can_view_inventory?: boolean
          can_view_reports?: boolean
          can_manage_account_statuses?: boolean
          can_manage_ads_statuses?: boolean
          can_manage_signup_requests?: boolean
          updated_at?: string
          updated_by?: string | null
          user_id: string
        }
        Update: {
          can_assign_employees?: boolean
          can_bulk_edit?: boolean
          can_change_account_status?: boolean
          can_change_ads_status?: boolean
          can_create_accounts?: boolean
          can_bulk_create_accounts?: boolean
          can_edit_account_fields?: boolean
          can_edit_notes?: boolean
          can_export_data?: boolean
          can_reveal_credentials?: boolean
          can_set_credentials?: boolean
          can_view_account_details?: boolean
          can_view_activity?: boolean
          can_view_inventory?: boolean
          can_view_reports?: boolean
          can_manage_account_statuses?: boolean
          can_manage_ads_statuses?: boolean
          can_manage_signup_requests?: boolean
          updated_at?: string
          updated_by?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "manager_permissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      security_audit_logs: {
        Row: {
          changed_by: string | null
          created_at: string
          field: string
          id: string
          new_value: string | null
          old_value: string | null
          subject_user_id: string | null
        }
        Insert: {
          changed_by?: string | null
          created_at?: string
          field: string
          id?: string
          new_value?: string | null
          old_value?: string | null
          subject_user_id?: string | null
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          field?: string
          id?: string
          new_value?: string | null
          old_value?: string | null
          subject_user_id?: string | null
        }
        Relationships: []
      }
      signup_requests: {
        Row: {
          id: string
          user_id: string
          email: string
          full_name: string
          status: Database["public"]["Enums"]["request_status"]
          email_verified_at: string | null
          reviewed_by: string | null
          reviewed_at: string | null
          rejection_reason: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          email: string
          full_name?: string
          status?: Database["public"]["Enums"]["request_status"]
          email_verified_at?: string | null
          reviewed_by?: string | null
          reviewed_at?: string | null
          rejection_reason?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          user_id?: string
          email?: string
          full_name?: string
          status?: Database["public"]["Enums"]["request_status"]
          email_verified_at?: string | null
          reviewed_by?: string | null
          reviewed_at?: string | null
          rejection_reason?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "signup_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          created_at: string
          id: string
          leader_id: string | null
          name: string
        }
        Insert: {
          created_at?: string
          id?: string
          leader_id?: string | null
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          leader_id?: string | null
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "teams_leader_fk"
            columns: ["leader_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      account_credential_flags: {
        Args: { _account_id: string }
        Returns: { has_password: boolean; has_two_factor: boolean }[]
      }
      archive_account: {
        Args: { _account_id: string }
        Returns: undefined
      }
      can_mutate_account: {
        Args: { _acc: string; _uid: string }
        Returns: boolean
      }
      can_view_account: {
        Args: { _acc: string; _uid: string }
        Returns: boolean
      }
      next_account_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      create_ig_account_with_credentials: {
        Args: {
          _username: string
          _password: string
          _two_factor?: string
          _employee_id?: string
        }
        Returns: string
      }
      ig_accounts_usernames_taken: {
        Args: { _usernames: string[] }
        Returns: string[]
      }
      restore_account: {
        Args: { _account_id: string }
        Returns: undefined
      }
      delete_account_status: {
        Args: { _id: string; _replacement_id?: string }
        Returns: undefined
      }
      delete_ads_status: {
        Args: { _id: string; _replacement_id?: string }
        Returns: undefined
      }
      decide_signup_request: {
        Args: {
          _request_id: string
          _decision: string
          _rejection_reason?: string | null
        }
        Returns: {
          outcome: string
          recipient_email: string
          recipient_name: string
        }[]
      }
      get_my_signup_request: {
        Args: never
        Returns: {
          id: string
          status: Database["public"]["Enums"]["request_status"]
          email_verified_at: string | null
          email_confirmed: boolean
          created_at: string
          reviewed_at: string | null
          rejection_reason: string | null
        }[]
      }
      list_signup_requests_for_reviewer: {
        Args: never
        Returns: {
          id: string
          user_id: string
          email: string
          full_name: string
          status: Database["public"]["Enums"]["request_status"]
          email_verified_at: string | null
          email_confirmed: boolean
          created_at: string
          reviewed_at: string | null
          reviewed_by: string | null
          rejection_reason: string | null
        }[]
      }
      resubmit_signup_request: {
        Args: never
        Returns: undefined
      }
      has_app_access: {
        Args: { _uid: string }
        Returns: boolean
      }
      reveal_account_credentials: {
        Args: { _account_id: string; _fields: string[] }
        Returns: Json
      }
      set_manager_permissions: {
        Args: { _permissions: Json; _user_id: string }
        Returns: undefined
      }
      set_employee_permissions: {
        Args: { _permissions: Json; _user_id: string }
        Returns: undefined
      }
      set_account_credentials: {
        Args: { _account_id: string; _password?: string; _two_factor?: string }
        Returns: undefined
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_team_leader_of: {
        Args: { _team: string; _uid: string }
        Returns: boolean
      }
      profile_emails: {
        Args: never
        Returns: {
          email: string
          id: string
        }[]
      }
    }
    Enums: {
      account_status:
        | "perfect"
        | "working"
        | "disabled"
        | "checkpoint"
        | "message_restriction"
        | "suspended"
        | "verification_required"
        | "error"
      ads_status:
        | "active"
        | "not_running"
        | "ad_error"
        | "restricted"
        | "review"
      app_role: "admin" | "manager" | "employee"
      funding_status: "funded" | "need_funds" | "pending" | "funding_error"
      request_status: "pending" | "approved" | "rejected" | "completed"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      account_status: [
        "perfect",
        "working",
        "disabled",
        "checkpoint",
        "message_restriction",
        "suspended",
        "verification_required",
        "error",
      ],
      ads_status: ["active", "not_running", "ad_error", "restricted", "review"],
      app_role: ["admin", "manager", "employee"],
      funding_status: ["funded", "need_funds", "pending", "funding_error"],
      request_status: ["pending", "approved", "rejected", "completed"],
    },
  },
} as const
