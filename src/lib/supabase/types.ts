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
    PostgrestVersion: "14.5"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      agreement_addresses: {
        Row: {
          confirmed_at: string
          full_address: string
          property_id: string
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string
          full_address: string
          property_id: string
        }
        Update: {
          confirmed_at?: string
          full_address?: string
          property_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agreement_addresses_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: true
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      agreement_requests: {
        Row: {
          assigned_at: string | null
          assigned_tenancy_id: string | null
          channel: string
          created_at: string
          dismissed_at: string | null
          expires_at: string
          id: string
          include_letterhead: boolean
          input: NonNullable<Json>
          nudge_texted_at: string | null
          operator_notified_at: string | null
          property_address: string
          property_id: string | null
          recipient_email: string
          room_id: string | null
          room_number: string | null
          send_count: number
          sent_at: string
          sign_ip: string | null
          signed_at: string | null
          signed_pdf_path: string | null
          status: string
          tenant_name: string
          tenant_signature_kind: string | null
          token: string
          unsigned_pdf_path: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string | null
          assigned_tenancy_id?: string | null
          channel: string
          created_at?: string
          dismissed_at?: string | null
          expires_at: string
          id?: string
          include_letterhead: boolean
          input: NonNullable<Json>
          nudge_texted_at?: string | null
          operator_notified_at?: string | null
          property_address: string
          property_id?: string | null
          recipient_email: string
          room_id?: string | null
          room_number?: string | null
          send_count?: number
          sent_at?: string
          sign_ip?: string | null
          signed_at?: string | null
          signed_pdf_path?: string | null
          status?: string
          tenant_name: string
          tenant_signature_kind?: string | null
          token?: string
          unsigned_pdf_path: string
        }
        Update: {
          assigned_at?: string | null
          assigned_tenancy_id?: string | null
          channel?: string
          created_at?: string
          dismissed_at?: string | null
          expires_at?: string
          id?: string
          include_letterhead?: boolean
          input?: NonNullable<Json>
          nudge_texted_at?: string | null
          operator_notified_at?: string | null
          property_address?: string
          property_id?: string | null
          recipient_email?: string
          room_id?: string | null
          room_number?: string | null
          send_count?: number
          sent_at?: string
          sign_ip?: string | null
          signed_at?: string | null
          signed_pdf_path?: string | null
          status?: string
          tenant_name?: string
          tenant_signature_kind?: string | null
          token?: string
          unsigned_pdf_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "agreement_requests_assigned_tenancy_id_fkey"
            columns: ["assigned_tenancy_id"]
            isOneToOne: false
            referencedRelation: "tenancies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agreement_requests_assigned_tenancy_id_fkey"
            columns: ["assigned_tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_current_month_status"
            referencedColumns: ["tenancy_id"]
          },
          {
            foreignKeyName: "agreement_requests_assigned_tenancy_id_fkey"
            columns: ["assigned_tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["tenancy_id"]
          },
          {
            foreignKeyName: "agreement_requests_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agreement_requests_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agreement_requests_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["room_id"]
          },
        ]
      }
      application_invites: {
        Row: {
          agreement_request_id: string | null
          applicant_email: string
          applicant_name: string | null
          cancelled_at: string | null
          claimed_at: string | null
          created_at: string
          created_by: string | null
          deposit_email_sent_at: string | null
          email_sent_at: string | null
          expires_at: string
          id: string
          lease_end_date: string | null
          lease_start_date: string | null
          property_id: string
          rent: number
          room_id: string
          room_pick: boolean
          security_deposit: number
          status: string
          tenant_email: string | null
          tenant_name: string | null
          tenant_phone: string | null
          token: string
          used_at: string | null
          website_application_id: string | null
        }
        ComputedFields: never
        Insert: {
          agreement_request_id?: string | null
          applicant_email: string
          applicant_name?: string | null
          cancelled_at?: string | null
          claimed_at?: string | null
          created_at?: string
          created_by?: string | null
          deposit_email_sent_at?: string | null
          email_sent_at?: string | null
          expires_at?: string
          id?: string
          lease_end_date?: string | null
          lease_start_date?: string | null
          property_id: string
          rent: number
          room_id: string
          room_pick?: boolean
          security_deposit: number
          status?: string
          tenant_email?: string | null
          tenant_name?: string | null
          tenant_phone?: string | null
          token: string
          used_at?: string | null
          website_application_id?: string | null
        }
        Update: {
          agreement_request_id?: string | null
          applicant_email?: string
          applicant_name?: string | null
          cancelled_at?: string | null
          claimed_at?: string | null
          created_at?: string
          created_by?: string | null
          deposit_email_sent_at?: string | null
          email_sent_at?: string | null
          expires_at?: string
          id?: string
          lease_end_date?: string | null
          lease_start_date?: string | null
          property_id?: string
          rent?: number
          room_id?: string
          room_pick?: boolean
          security_deposit?: number
          status?: string
          tenant_email?: string | null
          tenant_name?: string | null
          tenant_phone?: string | null
          token?: string
          used_at?: string | null
          website_application_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "application_invites_agreement_request_id_fkey"
            columns: ["agreement_request_id"]
            isOneToOne: false
            referencedRelation: "agreement_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_invites_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_invites_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "application_invites_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["room_id"]
          },
        ]
      }
      assistant_chat_messages: {
        Row: {
          content: NonNullable<Json>
          created_at: string
          id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          created_at?: string
          id?: string
          role: string
          user_id: string
        }
        Update: {
          content?: NonNullable<Json>
          created_at?: string
          id?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          after_data: Json | null
          before_data: Json | null
          changed_columns: string[] | null
          created_at: string
          id: string
          record_id: string | null
          table_name: string
          user_email: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          after_data?: Json | null
          before_data?: Json | null
          changed_columns?: string[] | null
          created_at?: string
          id?: string
          record_id?: string | null
          table_name: string
          user_email?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          after_data?: Json | null
          before_data?: Json | null
          changed_columns?: string[] | null
          created_at?: string
          id?: string
          record_id?: string | null
          table_name?: string
          user_email?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      board_comments: {
        Row: {
          author: string | null
          author_label: string | null
          created_at: string
          id: string
          task_id: string
          text: string
        }
        ComputedFields: never
        Insert: {
          author?: string | null
          author_label?: string | null
          created_at?: string
          id?: string
          task_id: string
          text: string
        }
        Update: {
          author?: string | null
          author_label?: string | null
          created_at?: string
          id?: string
          task_id?: string
          text?: string
        }
        Relationships: [
          {
            foreignKeyName: "board_comments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "board_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      board_prefs: {
        Row: {
          email_notifications: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          email_notifications?: boolean
          user_id: string
        }
        Update: {
          email_notifications?: boolean
          user_id?: string
        }
        Relationships: []
      }
      board_tasks: {
        Row: {
          assigned_label: string | null
          assigned_to: string | null
          created_at: string
          deadline: string | null
          description: string | null
          id: string
          last_completed_month: string | null
          missed_months: string[]
          needs_attention: boolean
          nudge_history: string[]
          recurring: boolean
          recurring_day: number | null
          seen_by_assignee: boolean
          seq: number
          status: string
          title: string
          updated_at: string
          urgent: boolean
        }
        ComputedFields: never
        Insert: {
          assigned_label?: string | null
          assigned_to?: string | null
          created_at?: string
          deadline?: string | null
          description?: string | null
          id?: string
          last_completed_month?: string | null
          missed_months?: string[]
          needs_attention?: boolean
          nudge_history?: string[]
          recurring?: boolean
          recurring_day?: number | null
          seen_by_assignee?: boolean
          seq?: never
          status?: string
          title: string
          updated_at?: string
          urgent?: boolean
        }
        Update: {
          assigned_label?: string | null
          assigned_to?: string | null
          created_at?: string
          deadline?: string | null
          description?: string | null
          id?: string
          last_completed_month?: string | null
          missed_months?: string[]
          needs_attention?: boolean
          nudge_history?: string[]
          recurring?: boolean
          recurring_day?: number | null
          seen_by_assignee?: boolean
          seq?: never
          status?: string
          title?: string
          updated_at?: string
          urgent?: boolean
        }
        Relationships: []
      }
      charge_notices: {
        Row: {
          attempts: number
          charge_id: string
          claimed_at: string | null
          created_at: string
          last_error: string | null
          send_after: string
          sent_at: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          charge_id: string
          claimed_at?: string | null
          created_at?: string
          last_error?: string | null
          send_after: string
          sent_at?: string | null
        }
        Update: {
          attempts?: number
          charge_id?: string
          claimed_at?: string | null
          created_at?: string
          last_error?: string | null
          send_after?: string
          sent_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "charge_notices_charge_id_fkey"
            columns: ["charge_id"]
            isOneToOne: true
            referencedRelation: "tenancy_charges"
            referencedColumns: ["id"]
          },
        ]
      }
      cleaner_schedule_change_queue: {
        Row: {
          cleaner_id: string
          created_at: string
          id: string
          reason: string | null
          sent_at: string | null
          week_start: string
        }
        ComputedFields: never
        Insert: {
          cleaner_id: string
          created_at?: string
          id?: string
          reason?: string | null
          sent_at?: string | null
          week_start: string
        }
        Update: {
          cleaner_id?: string
          created_at?: string
          id?: string
          reason?: string | null
          sent_at?: string | null
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "cleaner_schedule_change_queue_cleaner_id_fkey"
            columns: ["cleaner_id"]
            isOneToOne: false
            referencedRelation: "cleaners"
            referencedColumns: ["id"]
          },
        ]
      }
      cleaners: {
        Row: {
          created_at: string
          email: string
          enabled: boolean
          id: string
          name: string
          phone: string | null
          schedule_token: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          enabled?: boolean
          id?: string
          name: string
          phone?: string | null
          schedule_token?: string
        }
        Update: {
          created_at?: string
          email?: string
          enabled?: boolean
          id?: string
          name?: string
          phone?: string | null
          schedule_token?: string
        }
        Relationships: []
      }
      cleaning_records: {
        Row: {
          assigned_to: string | null
          cleaning_date: string
          created_at: string
          id: string
          kind: string
          notes: string | null
          property_id: string
          room_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          cleaning_date: string
          created_at?: string
          id?: string
          kind?: string
          notes?: string | null
          property_id: string
          room_id?: string | null
        }
        Update: {
          assigned_to?: string | null
          cleaning_date?: string
          created_at?: string
          id?: string
          kind?: string
          notes?: string | null
          property_id?: string
          room_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cleaning_records_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cleaning_records_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cleaning_records_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["room_id"]
          },
        ]
      }
      credential_access_log: {
        Row: {
          accessed_at: string
          accessed_by: string | null
          action: string | null
          credential_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          accessed_at?: string
          accessed_by?: string | null
          action?: string | null
          credential_id: string
          id?: string
        }
        Update: {
          accessed_at?: string
          accessed_by?: string | null
          action?: string | null
          credential_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "credential_access_log_credential_id_fkey"
            columns: ["credential_id"]
            isOneToOne: false
            referencedRelation: "credentials"
            referencedColumns: ["id"]
          },
        ]
      }
      credentials: {
        Row: {
          account_number: string | null
          category: Database["public"]["Enums"]["credential_category"]
          created_at: string
          id: string
          login_url: string | null
          notes: string | null
          owner_label: string | null
          password: string | null
          password_cipher: string | null
          property_id: string | null
          service_name: string
          updated_at: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          account_number?: string | null
          category: Database["public"]["Enums"]["credential_category"]
          created_at?: string
          id?: string
          login_url?: string | null
          notes?: string | null
          owner_label?: string | null
          password?: string | null
          password_cipher?: string | null
          property_id?: string | null
          service_name: string
          updated_at?: string
          username?: string | null
        }
        Update: {
          account_number?: string | null
          category?: Database["public"]["Enums"]["credential_category"]
          created_at?: string
          id?: string
          login_url?: string | null
          notes?: string | null
          owner_label?: string | null
          password?: string | null
          password_cipher?: string | null
          property_id?: string | null
          service_name?: string
          updated_at?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "credentials_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      credit_allocations: {
        Row: {
          amount: number
          created_at: string
          id: string
          kind: string
          note: string | null
          tenancy_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          kind: string
          note?: string | null
          tenancy_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          kind?: string
          note?: string | null
          tenancy_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "credit_allocations_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "tenancies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credit_allocations_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_current_month_status"
            referencedColumns: ["tenancy_id"]
          },
          {
            foreignKeyName: "credit_allocations_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["tenancy_id"]
          },
        ]
      }
      email_log: {
        Row: {
          channel: string
          context: string | null
          created_at: string
          error: string | null
          id: string
          last_opened_at: string | null
          open_count: number
          opened_at: string | null
          recipient: string
          resend_id: string | null
          status: string
          subject: string | null
          track_id: string | null
          type: string
        }
        ComputedFields: never
        Insert: {
          channel?: string
          context?: string | null
          created_at?: string
          error?: string | null
          id?: string
          last_opened_at?: string | null
          open_count?: number
          opened_at?: string | null
          recipient: string
          resend_id?: string | null
          status: string
          subject?: string | null
          track_id?: string | null
          type: string
        }
        Update: {
          channel?: string
          context?: string | null
          created_at?: string
          error?: string | null
          id?: string
          last_opened_at?: string | null
          open_count?: number
          opened_at?: string | null
          recipient?: string
          resend_id?: string | null
          status?: string
          subject?: string | null
          track_id?: string | null
          type?: string
        }
        Relationships: []
      }
      email_queue: {
        Row: {
          attempts: number
          bcc_addrs: string[] | null
          context: string | null
          created_at: string
          from_addr: string
          html_body: string | null
          id: string
          last_error: string | null
          reply_to: string | null
          sent_at: string | null
          status: string
          subject: string
          text_body: string | null
          to_addrs: string[]
          type: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          bcc_addrs?: string[] | null
          context?: string | null
          created_at?: string
          from_addr: string
          html_body?: string | null
          id?: string
          last_error?: string | null
          reply_to?: string | null
          sent_at?: string | null
          status?: string
          subject: string
          text_body?: string | null
          to_addrs: string[]
          type: string
        }
        Update: {
          attempts?: number
          bcc_addrs?: string[] | null
          context?: string | null
          created_at?: string
          from_addr?: string
          html_body?: string | null
          id?: string
          last_error?: string | null
          reply_to?: string | null
          sent_at?: string | null
          status?: string
          subject?: string
          text_body?: string | null
          to_addrs?: string[]
          type?: string
        }
        Relationships: []
      }
      emergency_contacts: {
        Row: {
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          expires_at: string | null
          id: string
          relationship: string | null
          requested_at: string | null
          submitted_at: string | null
          tenant_id: string
          token: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          relationship?: string | null
          requested_at?: string | null
          submitted_at?: string | null
          tenant_id: string
          token?: string
          updated_at?: string
        }
        Update: {
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          relationship?: string | null
          requested_at?: string | null
          submitted_at?: string | null
          tenant_id?: string
          token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "emergency_contacts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ignored_payers: {
        Row: {
          created_at: string
          created_by: string | null
          display_name: string
          payer_key: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          display_name: string
          payer_key: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          display_name?: string
          payer_key?: string
        }
        Relationships: []
      }
      leaseholders: {
        Row: {
          active: boolean
          created_at: string
          id: string
          name: string
          notes: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      listing_bot_acks: {
        Row: {
          acked_at: string
          message_id: number | null
          task_id: number
          user_id: number
        }
        ComputedFields: never
        Insert: {
          acked_at?: string
          message_id?: number | null
          task_id: number
          user_id: number
        }
        Update: {
          acked_at?: string
          message_id?: number | null
          task_id?: number
          user_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "listing_bot_acks_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "listing_bot_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_bot_members: {
        Row: {
          active: boolean
          first_name: string | null
          first_seen_at: string
          id: number
          joined_at: string | null
          last_name: string | null
          poster_names: string[]
          remind: boolean
          updated_at: string
          user_id: number | null
          username: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          first_name?: string | null
          first_seen_at?: string
          id?: number
          joined_at?: string | null
          last_name?: string | null
          poster_names?: string[]
          remind?: boolean
          updated_at?: string
          user_id?: number | null
          username?: string | null
        }
        Update: {
          active?: boolean
          first_name?: string | null
          first_seen_at?: string
          id?: number
          joined_at?: string | null
          last_name?: string | null
          poster_names?: string[]
          remind?: boolean
          updated_at?: string
          user_id?: number | null
          username?: string | null
        }
        Relationships: []
      }
      listing_bot_messages: {
        Row: {
          chat_id: number
          content: string
          created_at: string
          id: number
          role: string
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          content: string
          created_at?: string
          id?: number
          role: string
        }
        Update: {
          chat_id?: number
          content?: string
          created_at?: string
          id?: number
          role?: string
        }
        Relationships: []
      }
      listing_bot_posts: {
        Row: {
          chat_id: number
          created_at: string
          kind: string
          message_id: number
          task_ids: number[]
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          created_at?: string
          kind: string
          message_id: number
          task_ids?: number[]
        }
        Update: {
          chat_id?: number
          created_at?: string
          kind?: string
          message_id?: number
          task_ids?: number[]
        }
        Relationships: []
      }
      listing_bot_reminders: {
        Row: {
          created_at: string
          created_by: number | null
          enabled: boolean
          fail_count: number
          id: number
          include: string
          last_error: string | null
          last_run_at: string | null
          message: string
          needs_confirmation: boolean
          next_run_at: string | null
          schedule: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: number | null
          enabled?: boolean
          fail_count?: number
          id?: number
          include?: string
          last_error?: string | null
          last_run_at?: string | null
          message: string
          needs_confirmation?: boolean
          next_run_at?: string | null
          schedule: NonNullable<Json>
        }
        Update: {
          created_at?: string
          created_by?: number | null
          enabled?: boolean
          fail_count?: number
          id?: number
          include?: string
          last_error?: string | null
          last_run_at?: string | null
          message?: string
          needs_confirmation?: boolean
          next_run_at?: string | null
          schedule?: NonNullable<Json>
        }
        Relationships: []
      }
      listing_bot_snapshots: {
        Row: {
          data: NonNullable<Json>
          room_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          data: NonNullable<Json>
          room_id: string
          updated_at?: string
        }
        Update: {
          data?: NonNullable<Json>
          room_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      listing_bot_state: {
        Row: {
          dirty_at: string | null
          group_chat_id: number | null
          group_title: string | null
          id: boolean
          nag_next_at: string | null
          paused_at: string | null
          processing_at: string | null
          seeded_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          dirty_at?: string | null
          group_chat_id?: number | null
          group_title?: string | null
          id?: boolean
          nag_next_at?: string | null
          paused_at?: string | null
          processing_at?: string | null
          seeded_at?: string | null
          updated_at?: string
        }
        Update: {
          dirty_at?: string | null
          group_chat_id?: number | null
          group_title?: string | null
          id?: boolean
          nag_next_at?: string | null
          paused_at?: string | null
          processing_at?: string | null
          seeded_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      listing_bot_tasks: {
        Row: {
          assignee_ids: number[] | null
          chat_id: number
          created_at: string
          done_at: string | null
          id: number
          kind: string
          last_reminded_at: string | null
          lines: string[]
          reminder_id: number | null
          rooms: Json | null
        }
        ComputedFields: never
        Insert: {
          assignee_ids?: number[] | null
          chat_id: number
          created_at?: string
          done_at?: string | null
          id?: number
          kind?: string
          last_reminded_at?: string | null
          lines: string[]
          reminder_id?: number | null
          rooms?: Json | null
        }
        Update: {
          assignee_ids?: number[] | null
          chat_id?: number
          created_at?: string
          done_at?: string | null
          id?: number
          kind?: string
          last_reminded_at?: string | null
          lines?: string[]
          reminder_id?: number | null
          rooms?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "listing_bot_tasks_reminder_id_fkey"
            columns: ["reminder_id"]
            isOneToOne: false
            referencedRelation: "listing_bot_reminders"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_bot_updates: {
        Row: {
          received_at: string
          update_id: number
        }
        ComputedFields: never
        Insert: {
          received_at?: string
          update_id: number
        }
        Update: {
          received_at?: string
          update_id?: number
        }
        Relationships: []
      }
      login_reminders: {
        Row: {
          created_at: string
          created_by: string | null
          dismissed_at: string | null
          id: string
          message: string
          show_after: string | null
          tenancy_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          dismissed_at?: string | null
          id?: string
          message: string
          show_after?: string | null
          tenancy_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          dismissed_at?: string | null
          id?: string
          message?: string
          show_after?: string | null
          tenancy_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "login_reminders_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "tenancies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "login_reminders_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_current_month_status"
            referencedColumns: ["tenancy_id"]
          },
          {
            foreignKeyName: "login_reminders_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["tenancy_id"]
          },
        ]
      }
      marketing_channels: {
        Row: {
          active: boolean
          created_at: string
          id: string
          name: string
          notes: string | null
          platform: Database["public"]["Enums"]["marketing_platform"]
          posting_cadence_days: number | null
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          platform?: Database["public"]["Enums"]["marketing_platform"]
          posting_cadence_days?: number | null
          updated_at?: string
          url?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          platform?: Database["public"]["Enums"]["marketing_platform"]
          posting_cadence_days?: number | null
          updated_at?: string
          url?: string | null
        }
        Relationships: []
      }
      notification_recipients: {
        Row: {
          created_at: string
          email: string
          enabled: boolean
          id: string
          label: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          enabled?: boolean
          id?: string
          label?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          enabled?: boolean
          id?: string
          label?: string | null
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount: number
          created_at: string
          external_ref: string | null
          id: string
          method: string | null
          notes: string | null
          paid_on: string
          payment_type: Database["public"]["Enums"]["payment_type"]
          tenancy_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          external_ref?: string | null
          id?: string
          method?: string | null
          notes?: string | null
          paid_on: string
          payment_type?: Database["public"]["Enums"]["payment_type"]
          tenancy_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          external_ref?: string | null
          id?: string
          method?: string | null
          notes?: string | null
          paid_on?: string
          payment_type?: Database["public"]["Enums"]["payment_type"]
          tenancy_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "tenancies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_current_month_status"
            referencedColumns: ["tenancy_id"]
          },
          {
            foreignKeyName: "payments_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["tenancy_id"]
          },
        ]
      }
      posting_log: {
        Row: {
          ad_url: string | null
          channel_id: string
          id: string
          notes: string | null
          posted_at: string
        }
        ComputedFields: never
        Insert: {
          ad_url?: string | null
          channel_id: string
          id?: string
          notes?: string | null
          posted_at?: string
        }
        Update: {
          ad_url?: string | null
          channel_id?: string
          id?: string
          notes?: string | null
          posted_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "posting_log_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "marketing_channels"
            referencedColumns: ["id"]
          },
        ]
      }
      profit_costs: {
        Row: {
          amount: number
          cost_type: string
          created_at: string
          created_by: string | null
          id: string
          label: string | null
          month: string
          notes: string | null
          property_id: string | null
          ref: string
          source: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          cost_type: string
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string | null
          month: string
          notes?: string | null
          property_id?: string | null
          ref: string
          source?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          cost_type?: string
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string | null
          month?: string
          notes?: string | null
          property_id?: string | null
          ref?: string
          source?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profit_costs_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      profitability_line_items: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          id: string
          label: string
          side: string
          year: number
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          id?: string
          label: string
          side: string
          year: number
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string
          side?: string
          year?: number
        }
        Relationships: []
      }
      properties: {
        Row: {
          amenities_notes: string | null
          amenity_fees_yearly: number | null
          archived_at: string | null
          bathrooms: number | null
          bedrooms: number | null
          building_amenities: string[]
          building_name: string | null
          cleaning_fee_monthly: number | null
          created_at: string
          cross_street: string | null
          id: string
          insurance_monthly: number | null
          internet_monthly: number | null
          is_new_york: boolean
          leaseholder_id: string | null
          misc_fees_yearly: number | null
          neighborhood: string | null
          notes: string | null
          paused_at: string | null
          street_address: string
          unit_amenities: string[]
          unit_lease_end: string | null
          unit_lease_start: string | null
          unit_number: string
          unit_rent: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amenities_notes?: string | null
          amenity_fees_yearly?: number | null
          archived_at?: string | null
          bathrooms?: number | null
          bedrooms?: number | null
          building_amenities?: string[]
          building_name?: string | null
          cleaning_fee_monthly?: number | null
          created_at?: string
          cross_street?: string | null
          id?: string
          insurance_monthly?: number | null
          internet_monthly?: number | null
          is_new_york?: boolean
          leaseholder_id?: string | null
          misc_fees_yearly?: number | null
          neighborhood?: string | null
          notes?: string | null
          paused_at?: string | null
          street_address: string
          unit_amenities?: string[]
          unit_lease_end?: string | null
          unit_lease_start?: string | null
          unit_number: string
          unit_rent?: number | null
          updated_at?: string
        }
        Update: {
          amenities_notes?: string | null
          amenity_fees_yearly?: number | null
          archived_at?: string | null
          bathrooms?: number | null
          bedrooms?: number | null
          building_amenities?: string[]
          building_name?: string | null
          cleaning_fee_monthly?: number | null
          created_at?: string
          cross_street?: string | null
          id?: string
          insurance_monthly?: number | null
          internet_monthly?: number | null
          is_new_york?: boolean
          leaseholder_id?: string | null
          misc_fees_yearly?: number | null
          neighborhood?: string | null
          notes?: string | null
          paused_at?: string | null
          street_address?: string
          unit_amenities?: string[]
          unit_lease_end?: string | null
          unit_lease_start?: string | null
          unit_number?: string
          unit_rent?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "properties_leaseholder_id_fkey"
            columns: ["leaseholder_id"]
            isOneToOne: false
            referencedRelation: "leaseholders"
            referencedColumns: ["id"]
          },
        ]
      }
      property_cleaners: {
        Row: {
          cleaner_id: string
          created_at: string
          property_id: string
        }
        ComputedFields: never
        Insert: {
          cleaner_id: string
          created_at?: string
          property_id: string
        }
        Update: {
          cleaner_id?: string
          created_at?: string
          property_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_cleaners_cleaner_id_fkey"
            columns: ["cleaner_id"]
            isOneToOne: false
            referencedRelation: "cleaners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_cleaners_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      reconciliation_deposits: {
        Row: {
          amount: number
          created_at: string
          deposit_date: string | null
          dismissed_at: string | null
          dismissed_by: string | null
          external_ref: string
          id: string
          payer_key: string
          payment_id: string | null
          raw_description: string
          statement_id: string | null
          tenancy_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          deposit_date?: string | null
          dismissed_at?: string | null
          dismissed_by?: string | null
          external_ref: string
          id?: string
          payer_key: string
          payment_id?: string | null
          raw_description: string
          statement_id?: string | null
          tenancy_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          deposit_date?: string | null
          dismissed_at?: string | null
          dismissed_by?: string | null
          external_ref?: string
          id?: string
          payer_key?: string
          payment_id?: string | null
          raw_description?: string
          statement_id?: string | null
          tenancy_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reconciliation_deposits_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reconciliation_deposits_statement_id_fkey"
            columns: ["statement_id"]
            isOneToOne: false
            referencedRelation: "reconciliation_statements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reconciliation_deposits_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "tenancies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reconciliation_deposits_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_current_month_status"
            referencedColumns: ["tenancy_id"]
          },
          {
            foreignKeyName: "reconciliation_deposits_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["tenancy_id"]
          },
        ]
      }
      reconciliation_reversals: {
        Row: {
          amount: number
          created_at: string
          deposit_date: string | null
          external_ref: string
          id: string
          payer_key: string
          raw_description: string
          refund_payment_id: string | null
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          suspect_payment_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          deposit_date?: string | null
          external_ref: string
          id?: string
          payer_key: string
          raw_description: string
          refund_payment_id?: string | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          suspect_payment_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          deposit_date?: string | null
          external_ref?: string
          id?: string
          payer_key?: string
          raw_description?: string
          refund_payment_id?: string | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          suspect_payment_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reconciliation_reversals_refund_payment_id_fkey"
            columns: ["refund_payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reconciliation_reversals_suspect_payment_id_fkey"
            columns: ["suspect_payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      reconciliation_statements: {
        Row: {
          created_at: string
          deposit_count: number | null
          duplicate_count: number | null
          file_name: string | null
          file_path: string
          id: string
          max_deposit_date: string | null
          min_deposit_date: string | null
          note: string | null
          parsed_row_count: number | null
          source: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deposit_count?: number | null
          duplicate_count?: number | null
          file_name?: string | null
          file_path: string
          id?: string
          max_deposit_date?: string | null
          min_deposit_date?: string | null
          note?: string | null
          parsed_row_count?: number | null
          source?: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          deposit_count?: number | null
          duplicate_count?: number | null
          file_name?: string | null
          file_path?: string
          id?: string
          max_deposit_date?: string | null
          min_deposit_date?: string | null
          note?: string | null
          parsed_row_count?: number | null
          source?: string
          uploaded_by?: string | null
        }
        Relationships: []
      }
      rent_reminder_batches: {
        Row: {
          channel: string
          created_at: string
          id: string
          kind: string
          period_month: string
          recipient_count: number
          triggered_by: string | null
        }
        ComputedFields: never
        Insert: {
          channel?: string
          created_at?: string
          id?: string
          kind: string
          period_month: string
          recipient_count?: number
          triggered_by?: string | null
        }
        Update: {
          channel?: string
          created_at?: string
          id?: string
          kind?: string
          period_month?: string
          recipient_count?: number
          triggered_by?: string | null
        }
        Relationships: []
      }
      rent_reminder_emails: {
        Row: {
          created_at: string
          email_to: string
          error_text: string | null
          id: string
          period_month: string
          resend_id: string | null
          sent_at: string | null
          sms_sent_at: string | null
          tenancy_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email_to: string
          error_text?: string | null
          id?: string
          period_month: string
          resend_id?: string | null
          sent_at?: string | null
          sms_sent_at?: string | null
          tenancy_id: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          email_to?: string
          error_text?: string | null
          id?: string
          period_month?: string
          resend_id?: string | null
          sent_at?: string | null
          sms_sent_at?: string | null
          tenancy_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rent_reminder_emails_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "tenancies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rent_reminder_emails_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_current_month_status"
            referencedColumns: ["tenancy_id"]
          },
          {
            foreignKeyName: "rent_reminder_emails_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["tenancy_id"]
          },
          {
            foreignKeyName: "rent_reminder_emails_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      room_ads: {
        Row: {
          check_attempts: number
          check_due_at: string
          check_problem: string | null
          check_status: string | null
          checked_at: string | null
          created_at: string
          id: string
          posted_by: string | null
          posted_by_user_id: string | null
          room_id: string
          url: string
        }
        ComputedFields: never
        Insert: {
          check_attempts?: number
          check_due_at?: string
          check_problem?: string | null
          check_status?: string | null
          checked_at?: string | null
          created_at?: string
          id?: string
          posted_by?: string | null
          posted_by_user_id?: string | null
          room_id: string
          url: string
        }
        Update: {
          check_attempts?: number
          check_due_at?: string
          check_problem?: string | null
          check_status?: string | null
          checked_at?: string | null
          created_at?: string
          id?: string
          posted_by?: string | null
          posted_by_user_id?: string | null
          room_id?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_ads_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_ads_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["room_id"]
          },
        ]
      }
      room_change_events: {
        Row: {
          changed_at: string
          field: string
          followup_error: string | null
          followup_sent_at: string | null
          from_value: string | null
          id: string
          immediate_error: string | null
          immediate_sent_at: string | null
          room_id: string
          to_value: string | null
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          field: string
          followup_error?: string | null
          followup_sent_at?: string | null
          from_value?: string | null
          id?: string
          immediate_error?: string | null
          immediate_sent_at?: string | null
          room_id: string
          to_value?: string | null
        }
        Update: {
          changed_at?: string
          field?: string
          followup_error?: string | null
          followup_sent_at?: string | null
          from_value?: string | null
          id?: string
          immediate_error?: string | null
          immediate_sent_at?: string | null
          room_id?: string
          to_value?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "room_change_events_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_change_events_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["room_id"]
          },
        ]
      }
      rooms: {
        Row: {
          ad_boosted: boolean
          ad_posted_by: string | null
          ad_url: string | null
          available_from: string | null
          base_rent: number | null
          bundle_fee: number | null
          created_at: string
          facebook_ads: boolean
          has_ac: boolean
          has_private_bathroom: boolean
          id: string
          listing_action: Database["public"]["Enums"]["listing_action"]
          marketing_description: string | null
          notes: string | null
          pending_tenant: boolean
          photos_url: string | null
          property_id: string
          room_number: string | null
          status: Database["public"]["Enums"]["room_status"]
          total_rent: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ad_boosted?: boolean
          ad_posted_by?: string | null
          ad_url?: string | null
          available_from?: string | null
          base_rent?: number | null
          bundle_fee?: number | null
          created_at?: string
          facebook_ads?: boolean
          has_ac?: boolean
          has_private_bathroom?: boolean
          id?: string
          listing_action?: Database["public"]["Enums"]["listing_action"]
          marketing_description?: string | null
          notes?: string | null
          pending_tenant?: boolean
          photos_url?: string | null
          property_id: string
          room_number?: string | null
          status?: Database["public"]["Enums"]["room_status"]
          total_rent?: never
          updated_at?: string
        }
        Update: {
          ad_boosted?: boolean
          ad_posted_by?: string | null
          ad_url?: string | null
          available_from?: string | null
          base_rent?: number | null
          bundle_fee?: number | null
          created_at?: string
          facebook_ads?: boolean
          has_ac?: boolean
          has_private_bathroom?: boolean
          id?: string
          listing_action?: Database["public"]["Enums"]["listing_action"]
          marketing_description?: string | null
          notes?: string | null
          pending_tenant?: boolean
          photos_url?: string | null
          property_id?: string
          room_number?: string | null
          status?: Database["public"]["Enums"]["room_status"]
          total_rent?: never
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rooms_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_kpi_days: {
        Row: {
          account_key: string
          account_name: string
          agent: string
          day: string
          first_reply_hours: number | null
          followed_up: number | null
          handoffs: number | null
          id: string
          leads: number
          leads_by_address: NonNullable<Json>
          never_answered: number | null
          platform: string
          rejected: number | null
          replies_sent: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_key: string
          account_name: string
          agent: string
          day: string
          first_reply_hours?: number | null
          followed_up?: number | null
          handoffs?: number | null
          id?: string
          leads?: number
          leads_by_address?: NonNullable<Json>
          never_answered?: number | null
          platform?: string
          rejected?: number | null
          replies_sent?: number | null
          updated_at?: string
        }
        Update: {
          account_key?: string
          account_name?: string
          agent?: string
          day?: string
          first_reply_hours?: number | null
          followed_up?: number | null
          handoffs?: number | null
          id?: string
          leads?: number
          leads_by_address?: NonNullable<Json>
          never_answered?: number | null
          platform?: string
          rejected?: number | null
          replies_sent?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      sales_kpi_messages: {
        Row: {
          body: string
          direction: string
          id: string
          is_auto: boolean
          message_ref: string
          sent_at: string
          thread_id: string
          time_approx: boolean
        }
        ComputedFields: never
        Insert: {
          body?: string
          direction: string
          id?: string
          is_auto?: boolean
          message_ref: string
          sent_at: string
          thread_id: string
          time_approx?: boolean
        }
        Update: {
          body?: string
          direction?: string
          id?: string
          is_auto?: boolean
          message_ref?: string
          sent_at?: string
          thread_id?: string
          time_approx?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "sales_kpi_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "sales_kpi_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_kpi_prefs: {
        Row: {
          filters: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          filters: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          filters?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      sales_kpi_streams: {
        Row: {
          account_key: string
          account_name: string
          activity_received_at: string | null
          agent: string
          id: string
          last_received_at: string
          listings: NonNullable<Json>
          listings_as_of: string | null
          never_answered_leads: NonNullable<Json>
          open_as_of: string | null
          platform: string
          stale_alerted_at: string | null
          waiting_on_us: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          account_key: string
          account_name: string
          activity_received_at?: string | null
          agent: string
          id?: string
          last_received_at?: string
          listings?: NonNullable<Json>
          listings_as_of?: string | null
          never_answered_leads?: NonNullable<Json>
          open_as_of?: string | null
          platform?: string
          stale_alerted_at?: string | null
          waiting_on_us?: NonNullable<Json>
        }
        Update: {
          account_key?: string
          account_name?: string
          activity_received_at?: string | null
          agent?: string
          id?: string
          last_received_at?: string
          listings?: NonNullable<Json>
          listings_as_of?: string | null
          never_answered_leads?: NonNullable<Json>
          open_as_of?: string | null
          platform?: string
          stale_alerted_at?: string | null
          waiting_on_us?: NonNullable<Json>
        }
        Relationships: []
      }
      sales_kpi_threads: {
        Row: {
          account_key: string
          account_name: string
          ad_ref: string | null
          address: string | null
          agent: string
          id: string
          lead: string
          lead_ref: string | null
          platform: string
          rejected_at: string | null
          thread_ref: string
          unit: string | null
          unit_style: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_key: string
          account_name: string
          ad_ref?: string | null
          address?: string | null
          agent: string
          id?: string
          lead: string
          lead_ref?: string | null
          platform?: string
          rejected_at?: string | null
          thread_ref: string
          unit?: string | null
          unit_style?: string | null
          updated_at?: string
        }
        Update: {
          account_key?: string
          account_name?: string
          ad_ref?: string | null
          address?: string | null
          agent?: string
          id?: string
          lead?: string
          lead_ref?: string | null
          platform?: string
          rejected_at?: string | null
          thread_ref?: string
          unit?: string | null
          unit_style?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      sms_log: {
        Row: {
          body: string | null
          channel: string
          context: string | null
          created_at: string
          error: string | null
          id: string
          recipient: string
          status: string
          type: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          channel?: string
          context?: string | null
          created_at?: string
          error?: string | null
          id?: string
          recipient: string
          status: string
          type: string
        }
        Update: {
          body?: string | null
          channel?: string
          context?: string | null
          created_at?: string
          error?: string | null
          id?: string
          recipient?: string
          status?: string
          type?: string
        }
        Relationships: []
      }
      tab_notes: {
        Row: {
          content: string
          tab: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          content?: string
          tab: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          content?: string
          tab?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      telegram_activity_log: {
        Row: {
          chat_id: number
          created_at: string
          detail: Json | null
          error: string | null
          id: number
          kind: string
          latency_ms: number | null
          ok: boolean | null
          telegram_user_id: number | null
          text: string | null
          tool_name: string | null
          turn_id: string | null
          username: string | null
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          created_at?: string
          detail?: Json | null
          error?: string | null
          id?: number
          kind: string
          latency_ms?: number | null
          ok?: boolean | null
          telegram_user_id?: number | null
          text?: string | null
          tool_name?: string | null
          turn_id?: string | null
          username?: string | null
        }
        Update: {
          chat_id?: number
          created_at?: string
          detail?: Json | null
          error?: string | null
          id?: number
          kind?: string
          latency_ms?: number | null
          ok?: boolean | null
          telegram_user_id?: number | null
          text?: string | null
          tool_name?: string | null
          turn_id?: string | null
          username?: string | null
        }
        Relationships: []
      }
      telegram_chat_messages: {
        Row: {
          chat_id: number
          content: NonNullable<Json>
          created_at: string
          id: number
          role: string
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          content: NonNullable<Json>
          created_at?: string
          id?: number
          role: string
        }
        Update: {
          chat_id?: number
          content?: NonNullable<Json>
          created_at?: string
          id?: number
          role?: string
        }
        Relationships: []
      }
      telegram_updates: {
        Row: {
          chat_id: number | null
          received_at: string
          update_id: number
        }
        ComputedFields: never
        Insert: {
          chat_id?: number | null
          received_at?: string
          update_id: number
        }
        Update: {
          chat_id?: number | null
          received_at?: string
          update_id?: number
        }
        Relationships: []
      }
      tenancies: {
        Row: {
          balance_dismissed_at: string | null
          balance_dismissed_by: string | null
          created_at: string
          deposit_returned_amount: number | null
          deposit_returned_at: string | null
          deposit_returned_by: string | null
          first_month_rent: number | null
          id: string
          last_month_rent: number | null
          lease_end_date: string | null
          lease_end_reminded_30_at: string | null
          lease_end_reminded_at: string | null
          lease_pdf_path: string | null
          lease_start_date: string | null
          monthly_rent: number
          move_out_date: string | null
          move_out_notice_sent_at: string | null
          notes: string | null
          pause_source: string | null
          paused_at: string | null
          room_id: string
          security_deposit: number | null
          start_date: string
          status: Database["public"]["Enums"]["tenancy_status"]
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          balance_dismissed_at?: string | null
          balance_dismissed_by?: string | null
          created_at?: string
          deposit_returned_amount?: number | null
          deposit_returned_at?: string | null
          deposit_returned_by?: string | null
          first_month_rent?: number | null
          id?: string
          last_month_rent?: number | null
          lease_end_date?: string | null
          lease_end_reminded_30_at?: string | null
          lease_end_reminded_at?: string | null
          lease_pdf_path?: string | null
          lease_start_date?: string | null
          monthly_rent: number
          move_out_date?: string | null
          move_out_notice_sent_at?: string | null
          notes?: string | null
          pause_source?: string | null
          paused_at?: string | null
          room_id: string
          security_deposit?: number | null
          start_date: string
          status?: Database["public"]["Enums"]["tenancy_status"]
          tenant_id: string
          updated_at?: string
        }
        Update: {
          balance_dismissed_at?: string | null
          balance_dismissed_by?: string | null
          created_at?: string
          deposit_returned_amount?: number | null
          deposit_returned_at?: string | null
          deposit_returned_by?: string | null
          first_month_rent?: number | null
          id?: string
          last_month_rent?: number | null
          lease_end_date?: string | null
          lease_end_reminded_30_at?: string | null
          lease_end_reminded_at?: string | null
          lease_pdf_path?: string | null
          lease_start_date?: string | null
          monthly_rent?: number
          move_out_date?: string | null
          move_out_notice_sent_at?: string | null
          notes?: string | null
          pause_source?: string | null
          paused_at?: string | null
          room_id?: string
          security_deposit?: number | null
          start_date?: string
          status?: Database["public"]["Enums"]["tenancy_status"]
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenancies_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenancies_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["room_id"]
          },
          {
            foreignKeyName: "tenancies_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenancy_charges: {
        Row: {
          amount: number
          bill_id: string | null
          charged_on: string
          created_at: string
          dedupe_key: string | null
          id: string
          kind: string
          note: string | null
          tenancy_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          bill_id?: string | null
          charged_on?: string
          created_at?: string
          dedupe_key?: string | null
          id?: string
          kind: string
          note?: string | null
          tenancy_id: string
        }
        Update: {
          amount?: number
          bill_id?: string | null
          charged_on?: string
          created_at?: string
          dedupe_key?: string | null
          id?: string
          kind?: string
          note?: string | null
          tenancy_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenancy_charges_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "utility_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenancy_charges_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "tenancies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenancy_charges_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_current_month_status"
            referencedColumns: ["tenancy_id"]
          },
          {
            foreignKeyName: "tenancy_charges_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["tenancy_id"]
          },
        ]
      }
      tenancy_rent_history: {
        Row: {
          created_at: string
          effective_month: string
          id: string
          monthly_rent: number
          tenancy_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          effective_month: string
          id?: string
          monthly_rent: number
          tenancy_id: string
        }
        Update: {
          created_at?: string
          effective_month?: string
          id?: string
          monthly_rent?: number
          tenancy_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenancy_rent_history_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "tenancies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenancy_rent_history_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_current_month_status"
            referencedColumns: ["tenancy_id"]
          },
          {
            foreignKeyName: "tenancy_rent_history_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["tenancy_id"]
          },
        ]
      }
      tenant_payer_aliases: {
        Row: {
          created_at: string
          display_name: string | null
          id: string
          payer_key: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          id?: string
          payer_key: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          id?: string
          payer_key?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_payer_aliases_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          age: number | null
          created_at: string
          email: string | null
          full_name: string
          gender: string | null
          id: string
          notes: string | null
          pays_as: string | null
          phone: string | null
          profession: string | null
          social_links: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          age?: number | null
          created_at?: string
          email?: string | null
          full_name: string
          gender?: string | null
          id?: string
          notes?: string | null
          pays_as?: string | null
          phone?: string | null
          profession?: string | null
          social_links?: string[]
          updated_at?: string
        }
        Update: {
          age?: number | null
          created_at?: string
          email?: string | null
          full_name?: string
          gender?: string | null
          id?: string
          notes?: string | null
          pays_as?: string | null
          phone?: string | null
          profession?: string | null
          social_links?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      user_section_access: {
        Row: {
          blocked_sections: string[]
          granted_permissions: string[]
          updated_at: string
          updated_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          blocked_sections?: string[]
          granted_permissions?: string[]
          updated_at?: string
          updated_by?: string | null
          user_id: string
        }
        Update: {
          blocked_sections?: string[]
          granted_permissions?: string[]
          updated_at?: string
          updated_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      utility_bill_charges: {
        Row: {
          amount: number
          bill_id: string
          description: string | null
          id: string
          kind: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          bill_id: string
          description?: string | null
          id?: string
          kind?: string
        }
        Update: {
          amount?: number
          bill_id?: string
          description?: string | null
          id?: string
          kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "utility_bill_charges_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "utility_bills"
            referencedColumns: ["id"]
          },
        ]
      }
      utility_bill_files: {
        Row: {
          bill_id: string
          created_at: string
          file_name: string | null
          file_path: string
          file_sha256: string | null
          id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          bill_id: string
          created_at?: string
          file_name?: string | null
          file_path: string
          file_sha256?: string | null
          id?: string
          sort_order?: number
        }
        Update: {
          bill_id?: string
          created_at?: string
          file_name?: string | null
          file_path?: string
          file_sha256?: string | null
          id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "utility_bill_files_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "utility_bills"
            referencedColumns: ["id"]
          },
        ]
      }
      utility_bills: {
        Row: {
          account_number: string | null
          created_at: string
          file_sha256: string | null
          id: string
          notes: string | null
          overage_charged_at: string | null
          overage_dismissed: boolean
          period_end: string | null
          period_start: string | null
          property_id: string | null
          provider: string | null
          service_address: string | null
          source: string | null
          statement_date: string | null
          statement_path: string | null
          total_amount: number
          utility_type: string
        }
        ComputedFields: never
        Insert: {
          account_number?: string | null
          created_at?: string
          file_sha256?: string | null
          id?: string
          notes?: string | null
          overage_charged_at?: string | null
          overage_dismissed?: boolean
          period_end?: string | null
          period_start?: string | null
          property_id?: string | null
          provider?: string | null
          service_address?: string | null
          source?: string | null
          statement_date?: string | null
          statement_path?: string | null
          total_amount?: number
          utility_type?: string
        }
        Update: {
          account_number?: string | null
          created_at?: string
          file_sha256?: string | null
          id?: string
          notes?: string | null
          overage_charged_at?: string | null
          overage_dismissed?: boolean
          period_end?: string | null
          period_start?: string | null
          property_id?: string | null
          provider?: string | null
          service_address?: string | null
          source?: string | null
          statement_date?: string | null
          statement_path?: string | null
          total_amount?: number
          utility_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "utility_bills_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      utility_overage_alerts: {
        Row: {
          acknowledged_at: string | null
          amount: number
          bill_id: string | null
          created_at: string
          id: string
          period_label: string
          tenancy_id: string | null
          tenant_name: string
          unit_label: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          amount: number
          bill_id?: string | null
          created_at?: string
          id?: string
          period_label: string
          tenancy_id?: string | null
          tenant_name: string
          unit_label: string
        }
        Update: {
          acknowledged_at?: string | null
          amount?: number
          bill_id?: string | null
          created_at?: string
          id?: string
          period_label?: string
          tenancy_id?: string | null
          tenant_name?: string
          unit_label?: string
        }
        Relationships: [
          {
            foreignKeyName: "utility_overage_alerts_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "utility_bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "utility_overage_alerts_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "tenancies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "utility_overage_alerts_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_current_month_status"
            referencedColumns: ["tenancy_id"]
          },
          {
            foreignKeyName: "utility_overage_alerts_tenancy_id_fkey"
            columns: ["tenancy_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["tenancy_id"]
          },
        ]
      }
      utility_unit_hints: {
        Row: {
          created_at: string
          key: string
          property_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          key: string
          property_id: string
        }
        Update: {
          created_at?: string
          key?: string
          property_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "utility_unit_hints_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      v_current_month_status: {
        Row: {
          balance_due: number | null
          monthly_rent: number | null
          paid_this_month: number | null
          property_name: string | null
          room_id: string | null
          room_number: string | null
          tenancy_id: string | null
          tenant_email: string | null
          tenant_id: string | null
          tenant_name: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "tenancies_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenancies_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "v_room_occupancy"
            referencedColumns: ["room_id"]
          },
          {
            foreignKeyName: "tenancies_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      v_room_occupancy: {
        Row: {
          available_from: string | null
          building_name: string | null
          has_private_bathroom: boolean | null
          move_out_date: string | null
          neighborhood: string | null
          property_id: string | null
          property_name: string | null
          room_id: string | null
          room_number: string | null
          room_status: Database["public"]["Enums"]["room_status"] | null
          start_date: string | null
          street_address: string | null
          tenancy_id: string | null
          tenancy_rent: number | null
          tenancy_status: Database["public"]["Enums"]["tenancy_status"] | null
          tenant_email: string | null
          tenant_id: string | null
          tenant_name: string | null
          tenant_phone: string | null
          total_rent: number | null
          unit_number: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "rooms_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenancies_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      bot_run_query: { Args: { q: string }; Returns: Json }
      claim_due_charge_notices: {
        Args: Record<PropertyKey, never>
        Returns: {
          attempts: number
          charge_id: string
          claimed_at: string | null
          created_at: string
          last_error: string | null
          send_after: string
          sent_at: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "charge_notices"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      credential_password: { Args: { cred_id: string }; Returns: string }
      credential_password_internal: {
        Args: { cred_id: string }
        Returns: string
      }
      has_portal_permission: { Args: { perm: string }; Returns: boolean }
      has_portal_section: { Args: { section: string }; Returns: boolean }
      ingest_reconciliation_statement: {
        Args: { p_deposits: Json; p_statement: Json }
        Returns: Json
      }
      is_financial_operator: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      post_reconciliation_deposit: {
        Args: { p_deposit_id: string; p_tenancy_id: string }
        Returns: string
      }
      property_display_name: {
        Args: {
          building_name: string
          street_address: string
          unit_number: string
        }
        Returns: string
      }
      record_email_open: { Args: { p_track_id: string }; Returns: undefined }
      resolve_reconciliation_reversal: {
        Args: { p_mode: string; p_resolved_by: string; p_reversal_id: string }
        Returns: Json
      }
      set_credential_password: {
        Args: { cred_id: string; plaintext: string }
        Returns: undefined
      }
      update_tenancy_rent: {
        Args: {
          p_effective_from: string
          p_lease_end: string
          p_lease_start: string
          p_new_rate: number
          p_tenancy_id: string
        }
        Returns: undefined
      }
    }
    Enums: {
      credential_category:
        | "payment_portal"
        | "maintenance_portal"
        | "utility"
        | "internet"
        | "building_login"
        | "other"
      listing_action:
        | "no_action"
        | "update_price_or_date"
        | "delete_listing"
        | "boost_post"
        | "priority"
      marketing_platform:
        | "facebook"
        | "craigslist"
        | "instagram"
        | "zillow"
        | "apartments_com"
        | "other"
      payment_type:
        | "rent"
        | "security_deposit"
        | "late_fee"
        | "utility"
        | "other"
        | "refund"
        | "broker_fee"
      room_status: "occupied" | "available" | "reserved" | "maintenance"
      tenancy_status: "active" | "ended" | "upcoming"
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      credential_category: [
        "payment_portal",
        "maintenance_portal",
        "utility",
        "internet",
        "building_login",
        "other",
      ],
      listing_action: [
        "no_action",
        "update_price_or_date",
        "delete_listing",
        "boost_post",
        "priority",
      ],
      marketing_platform: [
        "facebook",
        "craigslist",
        "instagram",
        "zillow",
        "apartments_com",
        "other",
      ],
      payment_type: [
        "rent",
        "security_deposit",
        "late_fee",
        "utility",
        "other",
        "refund",
        "broker_fee",
      ],
      room_status: ["occupied", "available", "reserved", "maintenance"],
      tenancy_status: ["active", "ended", "upcoming"],
    },
  },
} as const
