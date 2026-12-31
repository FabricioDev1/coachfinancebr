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
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      app_admins: {
        Row: {
          user_id: string
        }
        ComputedFields: never
        Insert: {
          user_id: string
        }
        Update: {
          user_id?: string
        }
        Relationships: []
      }
      assistant_usage: {
        Row: {
          day: string
          user_id: string
          uses: number
        }
        ComputedFields: never
        Insert: {
          day: string
          user_id?: string
          uses?: number
        }
        Update: {
          day?: string
          user_id?: string
          uses?: number
        }
        Relationships: []
      }
      balance_snapshots: {
        Row: {
          amount: number
          balance_date: string
          calculated: number | null
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_date: string
          calculated?: number | null
          created_at?: string
          id?: string
          user_id?: string
        }
        Update: {
          amount?: number
          balance_date?: string
          calculated?: number | null
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      cards: {
        Row: {
          closing_day: number
          color: string
          created_at: string
          credit_limit: number
          due_day: number
          id: string
          name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          closing_day: number
          color?: string
          created_at?: string
          credit_limit: number
          due_day: number
          id?: string
          name: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          closing_day?: number
          color?: string
          created_at?: string
          credit_limit?: number
          due_day?: number
          id?: string
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          color: string
          created_at: string
          id: string
          is_system: boolean
          kind: string
          name: string
          sort_order: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          id?: string
          is_system?: boolean
          kind?: string
          name: string
          sort_order?: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          color?: string
          created_at?: string
          id?: string
          is_system?: boolean
          kind?: string
          name?: string
          sort_order?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      incomes: {
        Row: {
          amount: number
          created_at: string
          description: string
          id: string
          is_reserve: boolean
          received_date: string | null
          reference_month: string
          settled_at: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          description: string
          id?: string
          is_reserve?: boolean
          received_date?: string | null
          reference_month: string
          settled_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          amount?: number
          created_at?: string
          description?: string
          id?: string
          is_reserve?: boolean
          received_date?: string | null
          reference_month?: string
          settled_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      transactions: {
        Row: {
          amount: number
          card_id: string | null
          category: string
          created_at: string
          description: string
          due_date: string
          id: string
          installment_count: number
          installment_number: number
          issue_date: string
          paid_on: string | null
          parent_id: string | null
          payment_method: string
          payment_source: string
          recipient: string | null
          recurrence: string
          recurrence_months: number | null
          settled_at: string | null
          splits: Json | null
          status: string
          transaction_type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          card_id?: string | null
          category: string
          created_at?: string
          description: string
          due_date: string
          id?: string
          installment_count?: number
          installment_number?: number
          issue_date: string
          paid_on?: string | null
          parent_id?: string | null
          payment_method: string
          payment_source: string
          recipient?: string | null
          recurrence?: string
          recurrence_months?: number | null
          settled_at?: string | null
          splits?: Json | null
          status?: string
          transaction_type?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          amount?: number
          card_id?: string | null
          category?: string
          created_at?: string
          description?: string
          due_date?: string
          id?: string
          installment_count?: number
          installment_number?: number
          issue_date?: string
          paid_on?: string | null
          parent_id?: string | null
          payment_method?: string
          payment_source?: string
          recipient?: string | null
          recurrence?: string
          recurrence_months?: number | null
          settled_at?: string | null
          splits?: Json | null
          status?: string
          transaction_type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transactions_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      user_access: {
        Row: {
          admin_notified_at: string | null
          approval_seen_at: string | null
          decided_at: string | null
          email: string | null
          name: string | null
          requested_at: string
          status: string
          user_id: string
          user_notified_at: string | null
        }
        ComputedFields: never
        Insert: {
          admin_notified_at?: string | null
          approval_seen_at?: string | null
          decided_at?: string | null
          email?: string | null
          name?: string | null
          requested_at?: string
          status?: string
          user_id: string
          user_notified_at?: string | null
        }
        Update: {
          admin_notified_at?: string | null
          approval_seen_at?: string | null
          decided_at?: string | null
          email?: string | null
          name?: string | null
          requested_at?: string
          status?: string
          user_id?: string
          user_notified_at?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      category_name_key: { Args: { value: string }; Returns: string }
      consume_assistant_quota: { Args: { p_limit?: number }; Returns: boolean }
      ensure_default_categories: {
        Args: Record<PropertyKey, never>
        Returns: {
          color: string
          created_at: string
          id: string
          is_system: boolean
          kind: string
          name: string
          sort_order: number
          updated_at: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "categories"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_approved: { Args: Record<PropertyKey, never>; Returns: boolean }
      mark_access_approval_seen: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      seed_categories_for: { Args: { p_uid: string }; Returns: undefined }
      set_user_access: {
        Args: { p_status: string; p_user: string }
        Returns: {
          admin_notified_at: string | null
          approval_seen_at: string | null
          decided_at: string | null
          email: string | null
          name: string | null
          requested_at: string
          status: string
          user_id: string
          user_notified_at: string | null
        }
        SetofOptions: {
          from: "*"
          to: "user_access"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      transfer_category: {
        Args: { p_delete_source?: boolean; p_from: string; p_to: string }
        Returns: number
      }
      valid_transaction_splits: {
        Args: { p_amount: number; p_splits: Json; p_type: string }
        Returns: boolean
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
