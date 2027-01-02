export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "12.2.3";
  };
  public: {
    Tables: {
      chat_room_notification_preferences: {
        Row: {
          created_at: string;
          email_muted: boolean;
          id: string;
          profile_id: string;
          room_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email_muted?: boolean;
          id?: string;
          profile_id: string;
          room_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          email_muted?: boolean;
          id?: string;
          profile_id?: string;
          room_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chat_room_notification_preferences_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      conversation_participant: {
        Row: {
          conversation_id: string;
          profile_id: string;
        };
        ComputedFields: never;
        Insert: {
          conversation_id: string;
          profile_id: string;
        };
        Update: {
          conversation_id?: string;
          profile_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "conversationparticipant_conversation_id_fkey";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "conversations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "conversationparticipant_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      conversations: {
        Row: {
          admin_conversation: boolean;
          created_at: string | null;
          id: string;
        };
        ComputedFields: never;
        Insert: {
          admin_conversation?: boolean;
          created_at?: string | null;
          id?: string;
        };
        Update: {
          admin_conversation?: boolean;
          created_at?: string | null;
          id?: string;
        };
        Relationships: [];
      };
      discord_chatbot_conversations: {
        Row: {
          created_at: string;
          discord_channel_id: string | null;
          discord_user_id: string | null;
          id: string;
          prompt: string | null;
          response: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          discord_channel_id?: string | null;
          discord_user_id?: string | null;
          id?: string;
          prompt?: string | null;
          response?: string | null;
        };
        Update: {
          created_at?: string;
          discord_channel_id?: string | null;
          discord_user_id?: string | null;
          id?: string;
          prompt?: string | null;
          response?: string | null;
        };
        Relationships: [];
      };
      emails: {
        Row: {
          content: string | null;
          created_at: string;
          id: string;
          recipient_email: string;
          subject: string | null;
        };
        ComputedFields: never;
        Insert: {
          content?: string | null;
          created_at?: string;
          id?: string;
          recipient_email: string;
          subject?: string | null;
        };
        Update: {
          content?: string | null;
          created_at?: string;
          id?: string;
          recipient_email?: string;
          subject?: string | null;
        };
        Relationships: [];
      };
      Enrollments: {
        Row: {
          availability: Json | null;
          created_at: string;
          day: string | null;
          duration: number;
          end_date: string | null;
          end_time: string | null;
          frequency: Database["public"]["Enums"]["session_frequency"];
          id: string;
          inactivity_warning_level: number | null;
          inactivity_warning_sent_at: string | null;
          meetingId: string | null;
          pairing_id: string | null;
          paused: boolean;
          start_date: string | null;
          start_time: string | null;
          student_id: string | null;
          summary: string | null;
          tutor_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          availability?: Json | null;
          created_at?: string;
          day?: string | null;
          duration: number;
          end_date?: string | null;
          end_time?: string | null;
          frequency?: Database["public"]["Enums"]["session_frequency"];
          id?: string;
          inactivity_warning_level?: number | null;
          inactivity_warning_sent_at?: string | null;
          meetingId?: string | null;
          pairing_id?: string | null;
          paused?: boolean;
          start_date?: string | null;
          start_time?: string | null;
          student_id?: string | null;
          summary?: string | null;
          tutor_id?: string | null;
        };
        Update: {
          availability?: Json | null;
          created_at?: string;
          day?: string | null;
          duration?: number;
          end_date?: string | null;
          end_time?: string | null;
          frequency?: Database["public"]["Enums"]["session_frequency"];
          id?: string;
          inactivity_warning_level?: number | null;
          inactivity_warning_sent_at?: string | null;
          meetingId?: string | null;
          pairing_id?: string | null;
          paused?: boolean;
          start_date?: string | null;
          start_time?: string | null;
          student_id?: string | null;
          summary?: string | null;
          tutor_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "Enrollments_meetingId_fkey";
            columns: ["meetingId"];
            isOneToOne: false;
            referencedRelation: "Meetings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "Enrollments_pairing_id_fkey";
            columns: ["pairing_id"];
            isOneToOne: false;
            referencedRelation: "Pairings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "Enrollments_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "Enrollments_tutor_id_fkey";
            columns: ["tutor_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      Events: {
        Row: {
          created_at: string;
          date: string | null;
          hours: number | null;
          id: string;
          summary: string | null;
          tutor_id: string | null;
          type: Database["public"]["Enums"]["event_type"];
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          date?: string | null;
          hours?: number | null;
          id?: string;
          summary?: string | null;
          tutor_id?: string | null;
          type?: Database["public"]["Enums"]["event_type"];
        };
        Update: {
          created_at?: string;
          date?: string | null;
          hours?: number | null;
          id?: string;
          summary?: string | null;
          tutor_id?: string | null;
          type?: Database["public"]["Enums"]["event_type"];
        };
        Relationships: [
          {
            foreignKeyName: "Events_tutor_id_fkey";
            columns: ["tutor_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      Forms: {
        Row: {
          created_at: string;
          id: number;
          submitter: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: number;
          submitter?: string | null;
        };
        Update: {
          created_at?: string;
          id?: number;
          submitter?: string | null;
        };
        Relationships: [];
      };
      login_bans: {
        Row: {
          banned_at: string;
          banned_by: string;
          id: number;
          lifted_at: string | null;
          lifted_by: string | null;
          profile_id: string;
          reason: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          banned_at?: string;
          banned_by: string;
          id?: never;
          lifted_at?: string | null;
          lifted_by?: string | null;
          profile_id: string;
          reason: string;
          user_id: string;
        };
        Update: {
          banned_at?: string;
          banned_by?: string;
          id?: never;
          lifted_at?: string | null;
          lifted_by?: string | null;
          profile_id?: string;
          reason?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      Meetings: {
        Row: {
          created_at: string;
          id: string;
          link: string;
          meeting_id: string;
          name: string;
          password: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          link: string;
          meeting_id: string;
          name: string;
          password?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          link?: string;
          meeting_id?: string;
          name?: string;
          password?: string | null;
        };
        Relationships: [];
      };
      messages: {
        Row: {
          content: string | null;
          created_at: string;
          file: Json | null;
          id: string;
          room_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          content?: string | null;
          created_at?: string;
          file?: Json | null;
          id?: string;
          room_id: string;
          user_id: string;
        };
        Update: {
          content?: string | null;
          created_at?: string;
          file?: Json | null;
          id?: string;
          room_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "messages_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      Notifications: {
        Row: {
          created_at: string;
          id: string;
          previous_date: string | null;
          session_id: string | null;
          status: string | null;
          student_id: string | null;
          suggested_date: string | null;
          summary: string | null;
          tutor_id: string | null;
          type: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          previous_date?: string | null;
          session_id?: string | null;
          status?: string | null;
          student_id?: string | null;
          suggested_date?: string | null;
          summary?: string | null;
          tutor_id?: string | null;
          type?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          previous_date?: string | null;
          session_id?: string | null;
          status?: string | null;
          student_id?: string | null;
          suggested_date?: string | null;
          summary?: string | null;
          tutor_id?: string | null;
          type?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "Notifications_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "Sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      pairing_length_snapshots: {
        Row: {
          avg_days: number | null;
          captured_on: string;
          created_at: string;
          max_days: number | null;
          median_days: number | null;
          pairs: number;
          population: string;
          single_session_pairs: number;
        };
        ComputedFields: never;
        Insert: {
          avg_days?: number | null;
          captured_on?: string;
          created_at?: string;
          max_days?: number | null;
          median_days?: number | null;
          pairs?: number;
          population: string;
          single_session_pairs?: number;
        };
        Update: {
          avg_days?: number | null;
          captured_on?: string;
          created_at?: string;
          max_days?: number | null;
          median_days?: number | null;
          pairs?: number;
          population?: string;
          single_session_pairs?: number;
        };
        Relationships: [];
      };
      pairing_logs: {
        Row: {
          created_at: string | null;
          error: boolean | null;
          id: string;
          message: string;
          metadata: Json | null;
          role: string | null;
          type: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          error?: boolean | null;
          id?: string;
          message: string;
          metadata?: Json | null;
          role?: string | null;
          type: string;
        };
        Update: {
          created_at?: string | null;
          error?: boolean | null;
          id?: string;
          message?: string;
          metadata?: Json | null;
          role?: string | null;
          type?: string;
        };
        Relationships: [];
      };
      pairing_matches: {
        Row: {
          created_at: string;
          id: string;
          rejected_at: string | null;
          similarity: number | null;
          student_id: string;
          tutor_id: string;
          tutor_status: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          rejected_at?: string | null;
          similarity?: number | null;
          student_id: string;
          tutor_id: string;
          tutor_status?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          rejected_at?: string | null;
          similarity?: number | null;
          student_id?: string;
          tutor_id?: string;
          tutor_status?: string | null;
        };
        Relationships: [];
      };
      pairing_requests: {
        Row: {
          created_at: string;
          exclude_rejected_tutors: boolean;
          id: string;
          in_queue: boolean;
          notes: string | null;
          priority: number;
          status: string;
          type: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          exclude_rejected_tutors?: boolean;
          id?: string;
          in_queue?: boolean;
          notes?: string | null;
          priority: number;
          status?: string;
          type: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          exclude_rejected_tutors?: boolean;
          id?: string;
          in_queue?: boolean;
          notes?: string | null;
          priority?: number;
          status?: string;
          type?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pairing_requests_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      Pairings: {
        Row: {
          created_at: string;
          id: string;
          student_id: string;
          tutor_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          student_id: string;
          tutor_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          student_id?: string;
          tutor_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pairings_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pairings_tutor_id_fkey";
            columns: ["tutor_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      parental_consents: {
        Row: {
          consent_text_version: string | null;
          created_at: string;
          expires_at: string;
          id: string;
          parent_email: string;
          parent_name: string | null;
          pending_profile: Json | null;
          profile_id: string | null;
          requested_by: string | null;
          resolved_at: string | null;
          resolved_ip: string | null;
          resolved_user_agent: string | null;
          status: string;
          student_first_name: string;
          token_hash: string;
        };
        ComputedFields: never;
        Insert: {
          consent_text_version?: string | null;
          created_at?: string;
          expires_at: string;
          id?: string;
          parent_email: string;
          parent_name?: string | null;
          pending_profile?: Json | null;
          profile_id?: string | null;
          requested_by?: string | null;
          resolved_at?: string | null;
          resolved_ip?: string | null;
          resolved_user_agent?: string | null;
          status?: string;
          student_first_name: string;
          token_hash: string;
        };
        Update: {
          consent_text_version?: string | null;
          created_at?: string;
          expires_at?: string;
          id?: string;
          parent_email?: string;
          parent_name?: string | null;
          pending_profile?: Json | null;
          profile_id?: string | null;
          requested_by?: string | null;
          resolved_at?: string | null;
          resolved_ip?: string | null;
          resolved_user_agent?: string | null;
          status?: string;
          student_first_name?: string;
          token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "parental_consents_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profile_status_changes: {
        Row: {
          changed_at: string;
          changed_by: string | null;
          from_status: string | null;
          id: number;
          profile_id: string;
          role: string | null;
          to_status: string;
        };
        ComputedFields: never;
        Insert: {
          changed_at?: string;
          changed_by?: string | null;
          from_status?: string | null;
          id?: never;
          profile_id: string;
          role?: string | null;
          to_status: string;
        };
        Update: {
          changed_at?: string;
          changed_by?: string | null;
          from_status?: string | null;
          id?: never;
          profile_id?: string;
          role?: string | null;
          to_status?: string;
        };
        Relationships: [];
      };
      Profiles: {
        Row: {
          age: string | null;
          ai_tutor_chatlogs: string | null;
          availability: Json[] | null;
          created_at: string;
          date_of_birth: string | null;
          deactivated_at: string | null;
          deactivated_by: string | null;
          email: string | null;
          first_name: string;
          gender: string | null;
          grade: string | null;
          id: string;
          languages_spoken: string[] | null;
          last_name: string;
          orientation_completed_at: string | null;
          parent_email: string | null;
          parent_name: string | null;
          parent_phone: string | null;
          phone_number: string | null;
          role: string | null;
          settings_id: string;
          start_date: string | null;
          status: Database["public"]["Enums"]["profile_status"];
          student_number: string | null;
          subject_embed: string | null;
          subjects_of_interest: string[] | null;
          timezone: string | null;
          tutor_ids: string[] | null;
          tutoring_hours: number | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          age?: string | null;
          ai_tutor_chatlogs?: string | null;
          availability?: Json[] | null;
          created_at?: string;
          date_of_birth?: string | null;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          email?: string | null;
          first_name: string;
          gender?: string | null;
          grade?: string | null;
          id?: string;
          languages_spoken?: string[] | null;
          last_name: string;
          orientation_completed_at?: string | null;
          parent_email?: string | null;
          parent_name?: string | null;
          parent_phone?: string | null;
          phone_number?: string | null;
          role?: string | null;
          settings_id: string;
          start_date?: string | null;
          status: Database["public"]["Enums"]["profile_status"];
          student_number?: string | null;
          subject_embed?: string | null;
          subjects_of_interest?: string[] | null;
          timezone?: string | null;
          tutor_ids?: string[] | null;
          tutoring_hours?: number | null;
          user_id?: string | null;
        };
        Update: {
          age?: string | null;
          ai_tutor_chatlogs?: string | null;
          availability?: Json[] | null;
          created_at?: string;
          date_of_birth?: string | null;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          email?: string | null;
          first_name?: string;
          gender?: string | null;
          grade?: string | null;
          id?: string;
          languages_spoken?: string[] | null;
          last_name?: string;
          orientation_completed_at?: string | null;
          parent_email?: string | null;
          parent_name?: string | null;
          parent_phone?: string | null;
          phone_number?: string | null;
          role?: string | null;
          settings_id?: string;
          start_date?: string | null;
          status?: Database["public"]["Enums"]["profile_status"];
          student_number?: string | null;
          subject_embed?: string | null;
          subjects_of_interest?: string[] | null;
          timezone?: string | null;
          tutor_ids?: string[] | null;
          tutoring_hours?: number | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "Profiles_settings_id_fkey";
            columns: ["settings_id"];
            isOneToOne: true;
            referencedRelation: "user_notification_settings";
            referencedColumns: ["id"];
          },
        ];
      };
      Requests: {
        Row: {
          created_at: string;
          id: string;
          request_information: Json | null;
          request_type: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          request_information?: Json | null;
          request_type?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          request_information?: Json | null;
          request_type?: string | null;
        };
        Relationships: [];
      };
      session_reminders: {
        Row: {
          created_at: string;
          description: string | null;
          id: number;
          message_id: string | null;
          recipient_id: string | null;
          session_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string | null;
          id?: number;
          message_id?: string | null;
          recipient_id?: string | null;
          session_id?: string | null;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          id?: number;
          message_id?: string | null;
          recipient_id?: string | null;
          session_id?: string | null;
        };
        Relationships: [];
      };
      session_transcripts: {
        Row: {
          attempts: number;
          candidate_session_ids: string[];
          created_at: string;
          delete_requested_at: string | null;
          download_token: string | null;
          download_url: string | null;
          id: string;
          last_error: string | null;
          match_status: string;
          next_attempt_at: string;
          processing_status: string;
          recording_end: string | null;
          recording_start: string | null;
          session_id: string | null;
          storage_path: string | null;
          updated_at: string;
          zoom_file_id: string;
          zoom_meeting_number: string;
          zoom_meeting_uuid: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          candidate_session_ids?: string[];
          created_at?: string;
          delete_requested_at?: string | null;
          download_token?: string | null;
          download_url?: string | null;
          id?: string;
          last_error?: string | null;
          match_status: string;
          next_attempt_at?: string;
          processing_status?: string;
          recording_end?: string | null;
          recording_start?: string | null;
          session_id?: string | null;
          storage_path?: string | null;
          updated_at?: string;
          zoom_file_id: string;
          zoom_meeting_number: string;
          zoom_meeting_uuid: string;
        };
        Update: {
          attempts?: number;
          candidate_session_ids?: string[];
          created_at?: string;
          delete_requested_at?: string | null;
          download_token?: string | null;
          download_url?: string | null;
          id?: string;
          last_error?: string | null;
          match_status?: string;
          next_attempt_at?: string;
          processing_status?: string;
          recording_end?: string | null;
          recording_start?: string | null;
          session_id?: string | null;
          storage_path?: string | null;
          updated_at?: string;
          zoom_file_id?: string;
          zoom_meeting_number?: string;
          zoom_meeting_uuid?: string;
        };
        Relationships: [
          {
            foreignKeyName: "session_transcripts_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "Sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      Sessions: {
        Row: {
          cancelled_at: string | null;
          created_at: string;
          date: string | null;
          duration: number;
          enrollment_id: string | null;
          id: string;
          is_first_session: boolean;
          is_question_or_concern: boolean;
          is_standalone: boolean;
          meeting_id: string | null;
          session_exit_form: string | null;
          status: Database["public"]["Enums"]["session_status"] | null;
          student_id: string | null;
          subject: string | null;
          summary: string | null;
          tutor_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          cancelled_at?: string | null;
          created_at?: string;
          date?: string | null;
          duration: number;
          enrollment_id?: string | null;
          id?: string;
          is_first_session?: boolean;
          is_question_or_concern?: boolean;
          is_standalone?: boolean;
          meeting_id?: string | null;
          session_exit_form?: string | null;
          status?: Database["public"]["Enums"]["session_status"] | null;
          student_id?: string | null;
          subject?: string | null;
          summary?: string | null;
          tutor_id?: string | null;
        };
        Update: {
          cancelled_at?: string | null;
          created_at?: string;
          date?: string | null;
          duration?: number;
          enrollment_id?: string | null;
          id?: string;
          is_first_session?: boolean;
          is_question_or_concern?: boolean;
          is_standalone?: boolean;
          meeting_id?: string | null;
          session_exit_form?: string | null;
          status?: Database["public"]["Enums"]["session_status"] | null;
          student_id?: string | null;
          subject?: string | null;
          summary?: string | null;
          tutor_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "Sessions_enrollment_id_fkey";
            columns: ["enrollment_id"];
            isOneToOne: false;
            referencedRelation: "Enrollments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "Sessions_meeting_id_fkey";
            columns: ["meeting_id"];
            isOneToOne: false;
            referencedRelation: "Meetings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "Sessions_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "Sessions_tutor_id_fkey";
            columns: ["tutor_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      spot_check_cc: {
        Row: {
          emails: string[];
          updated_at: string;
          updated_by: string | null;
          weekday: number;
        };
        ComputedFields: never;
        Insert: {
          emails?: string[];
          updated_at?: string;
          updated_by?: string | null;
          weekday: number;
        };
        Update: {
          emails?: string[];
          updated_at?: string;
          updated_by?: string | null;
          weekday?: number;
        };
        Relationships: [
          {
            foreignKeyName: "spot_check_cc_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      spot_checks: {
        Row: {
          checkpoint: string;
          created_at: string;
          details: NonNullable<Json>;
          dry_run: boolean;
          email_cc: string[] | null;
          email_error: string | null;
          email_message_id: string | null;
          email_sent_at: string | null;
          email_subject: string | null;
          email_to: string[] | null;
          email_type: string | null;
          hour_restored_at: string | null;
          hour_revoked: boolean;
          id: string;
          locked: boolean;
          outcome: string;
          prior_status: Database["public"]["Enums"]["session_status"] | null;
          resolved_at: string | null;
          resolved_by: string | null;
          review_status: string;
          session_id: string;
          strike_given: boolean;
          strike_removed_at: string | null;
          student_id: string | null;
          ticket_id: string | null;
          tutor_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          checkpoint: string;
          created_at?: string;
          details?: NonNullable<Json>;
          dry_run?: boolean;
          email_cc?: string[] | null;
          email_error?: string | null;
          email_message_id?: string | null;
          email_sent_at?: string | null;
          email_subject?: string | null;
          email_to?: string[] | null;
          email_type?: string | null;
          hour_restored_at?: string | null;
          hour_revoked?: boolean;
          id?: string;
          locked?: boolean;
          outcome: string;
          prior_status?: Database["public"]["Enums"]["session_status"] | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          review_status?: string;
          session_id: string;
          strike_given?: boolean;
          strike_removed_at?: string | null;
          student_id?: string | null;
          ticket_id?: string | null;
          tutor_id?: string | null;
        };
        Update: {
          checkpoint?: string;
          created_at?: string;
          details?: NonNullable<Json>;
          dry_run?: boolean;
          email_cc?: string[] | null;
          email_error?: string | null;
          email_message_id?: string | null;
          email_sent_at?: string | null;
          email_subject?: string | null;
          email_to?: string[] | null;
          email_type?: string | null;
          hour_restored_at?: string | null;
          hour_revoked?: boolean;
          id?: string;
          locked?: boolean;
          outcome?: string;
          prior_status?: Database["public"]["Enums"]["session_status"] | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          review_status?: string;
          session_id?: string;
          strike_given?: boolean;
          strike_removed_at?: string | null;
          student_id?: string | null;
          ticket_id?: string | null;
          tutor_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "spot_checks_resolved_by_fkey";
            columns: ["resolved_by"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "spot_checks_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "Sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "spot_checks_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "spot_checks_ticket_id_fkey";
            columns: ["ticket_id"];
            isOneToOne: false;
            referencedRelation: "tickets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "spot_checks_tutor_id_fkey";
            columns: ["tutor_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      student_grade_promotions: {
        Row: {
          promoted_at: string;
          promoted_count: number;
          school_year: number;
        };
        ComputedFields: never;
        Insert: {
          promoted_at?: string;
          promoted_count?: number;
          school_year: number;
        };
        Update: {
          promoted_at?: string;
          promoted_count?: number;
          school_year?: number;
        };
        Relationships: [];
      };
      sub_hotline: {
        Row: {
          joined_at: string;
          tutor_id: string;
        };
        ComputedFields: never;
        Insert: {
          joined_at?: string;
          tutor_id: string;
        };
        Update: {
          joined_at?: string;
          tutor_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sub_hotline_tutor_id_fkey";
            columns: ["tutor_id"];
            isOneToOne: true;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      substitute_requests: {
        Row: {
          admin_alerted_at: string | null;
          admin_note: string | null;
          claim_deadline: string;
          claimed_at: string | null;
          claimed_by: string | null;
          close_reason: string | null;
          closed_at: string | null;
          closed_by: string | null;
          created_at: string;
          eligible_notified_at: string | null;
          id: string;
          opened_at: string | null;
          reason: string | null;
          requested_by: string;
          requester_notify_pending: boolean;
          session_id: string;
          session_start: string;
          status: Database["public"]["Enums"]["substitute_request_status"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          admin_alerted_at?: string | null;
          admin_note?: string | null;
          claim_deadline: string;
          claimed_at?: string | null;
          claimed_by?: string | null;
          close_reason?: string | null;
          closed_at?: string | null;
          closed_by?: string | null;
          created_at?: string;
          eligible_notified_at?: string | null;
          id?: string;
          opened_at?: string | null;
          reason?: string | null;
          requested_by: string;
          requester_notify_pending?: boolean;
          session_id: string;
          session_start: string;
          status: Database["public"]["Enums"]["substitute_request_status"];
          updated_at?: string;
        };
        Update: {
          admin_alerted_at?: string | null;
          admin_note?: string | null;
          claim_deadline?: string;
          claimed_at?: string | null;
          claimed_by?: string | null;
          close_reason?: string | null;
          closed_at?: string | null;
          closed_by?: string | null;
          created_at?: string;
          eligible_notified_at?: string | null;
          id?: string;
          opened_at?: string | null;
          reason?: string | null;
          requested_by?: string;
          requester_notify_pending?: boolean;
          session_id?: string;
          session_start?: string;
          status?: Database["public"]["Enums"]["substitute_request_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "substitute_requests_claimed_by_fkey";
            columns: ["claimed_by"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "substitute_requests_closed_by_fkey";
            columns: ["closed_by"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "substitute_requests_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "substitute_requests_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "Sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      tickets: {
        Row: {
          category: string;
          contact_email: string | null;
          created_at: string;
          description: string;
          id: string;
          page_url: string | null;
          profile_id: string | null;
          session_id: string | null;
          source: string;
          status: string;
          subject: string;
          urgency: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          contact_email?: string | null;
          created_at?: string;
          description: string;
          id?: string;
          page_url?: string | null;
          profile_id?: string | null;
          session_id?: string | null;
          source?: string;
          status?: string;
          subject: string;
          urgency?: string;
          user_id?: string | null;
        };
        Update: {
          category?: string;
          contact_email?: string | null;
          created_at?: string;
          description?: string;
          id?: string;
          page_url?: string | null;
          profile_id?: string | null;
          session_id?: string | null;
          source?: string;
          status?: string;
          subject?: string;
          urgency?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "tickets_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tickets_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "Sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      tutor_deletion_audit: {
        Row: {
          actor_id: string;
          auth_user_id: string | null;
          completed_at: string | null;
          created_at: string;
          email: string | null;
          failure: string | null;
          first_access_failure: boolean;
          id: string;
          profile_id: string;
          reason: string;
          recovery_attempted: boolean;
          settings_id: string | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          auth_user_id?: string | null;
          completed_at?: string | null;
          created_at?: string;
          email?: string | null;
          failure?: string | null;
          first_access_failure: boolean;
          id?: string;
          profile_id: string;
          reason: string;
          recovery_attempted: boolean;
          settings_id?: string | null;
          status: string;
        };
        Update: {
          actor_id?: string;
          auth_user_id?: string | null;
          completed_at?: string | null;
          created_at?: string;
          email?: string | null;
          failure?: string | null;
          first_access_failure?: boolean;
          id?: string;
          profile_id?: string;
          reason?: string;
          recovery_attempted?: boolean;
          settings_id?: string | null;
          status?: string;
        };
        Relationships: [];
      };
      tutor_manual_versions: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: number;
          sections: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: never;
          sections: NonNullable<Json>;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: never;
          sections?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "tutor_manual_versions_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      User_Availabilities: {
        Row: {
          created_at: string;
          day_of_the_week: number | null;
          end_time: string | null;
          id: number;
          profile_id: string | null;
          start_time: string | null;
          timezone: Database["public"]["Enums"]["timezone"] | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          day_of_the_week?: number | null;
          end_time?: string | null;
          id?: number;
          profile_id?: string | null;
          start_time?: string | null;
          timezone?: Database["public"]["Enums"]["timezone"] | null;
        };
        Update: {
          created_at?: string;
          day_of_the_week?: number | null;
          end_time?: string | null;
          id?: number;
          profile_id?: string | null;
          start_time?: string | null;
          timezone?: Database["public"]["Enums"]["timezone"] | null;
        };
        Relationships: [
          {
            foreignKeyName: "User_Availabilities_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      user_notification_settings: {
        Row: {
          created_at: string;
          email_tutoring_session_notifications_enabled: boolean;
          email_webinar_notifications_enabled: boolean;
          id: string;
          text_tutoring_session_notifications_enabled: boolean;
          text_webinar_notifications_enabled: boolean;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email_tutoring_session_notifications_enabled?: boolean;
          email_webinar_notifications_enabled?: boolean;
          id?: string;
          text_tutoring_session_notifications_enabled?: boolean;
          text_webinar_notifications_enabled?: boolean;
        };
        Update: {
          created_at?: string;
          email_tutoring_session_notifications_enabled?: boolean;
          email_webinar_notifications_enabled?: boolean;
          id?: string;
          text_tutoring_session_notifications_enabled?: boolean;
          text_webinar_notifications_enabled?: boolean;
        };
        Relationships: [];
      };
      user_settings: {
        Row: {
          created_at: string;
          email: string | null;
          last_active_profile_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email?: string | null;
          last_active_profile_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          email?: string | null;
          last_active_profile_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_settings_last_active_profile_id_fkey";
            columns: ["last_active_profile_id"];
            isOneToOne: true;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      weekly_meeting_schedules: {
        Row: {
          created_at: string;
          day_of_week: Database["public"]["Enums"]["day_of_week"];
          description: string;
          end_time: string;
          id: string;
          meeting_id: string | null;
          start_time: string;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          day_of_week: Database["public"]["Enums"]["day_of_week"];
          description?: string;
          end_time: string;
          id?: string;
          meeting_id?: string | null;
          start_time: string;
          title?: string;
        };
        Update: {
          created_at?: string;
          day_of_week?: Database["public"]["Enums"]["day_of_week"];
          description?: string;
          end_time?: string;
          id?: string;
          meeting_id?: string | null;
          start_time?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "meeting_schedules_meeting_id_fkey";
            columns: ["meeting_id"];
            isOneToOne: false;
            referencedRelation: "Meetings";
            referencedColumns: ["id"];
          },
        ];
      };
      zoom_identities: {
        Row: {
          created_at: string;
          id: string;
          profile_id: string;
          source: string;
          zoom_email: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          profile_id: string;
          source: string;
          zoom_email: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          profile_id?: string;
          source?: string;
          zoom_email?: string;
        };
        Relationships: [
          {
            foreignKeyName: "zoom_identities_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      zoom_participant_events: {
        Row: {
          action: string;
          email: string | null;
          id: string;
          name: string;
          participant_id: string;
          session_id: string | null;
          timestamp: string;
          zoom_meeting_uuid: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          email?: string | null;
          id?: string;
          name: string;
          participant_id: string;
          session_id?: string | null;
          timestamp?: string;
          zoom_meeting_uuid?: string | null;
        };
        Update: {
          action?: string;
          email?: string | null;
          id?: string;
          name?: string;
          participant_id?: string;
          session_id?: string | null;
          timestamp?: string;
          zoom_meeting_uuid?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "zoom_participant_events_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "Sessions";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      Emails: {
        Row: {
          created_at: string | null;
          description: string | null;
          id: number | null;
          message_id: string | null;
          recipient_id: string | null;
          session_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          description?: string | null;
          id?: number | null;
          message_id?: string | null;
          recipient_id?: string | null;
          session_id?: string | null;
        };
        Update: {
          created_at?: string | null;
          description?: string | null;
          id?: number | null;
          message_id?: string | null;
          recipient_id?: string | null;
          session_id?: string | null;
        };
        Relationships: [];
      };
      spot_check_student_tally: {
        Row: {
          did_not_happen: number | null;
          first_name: string | null;
          last_name: string | null;
          late_cancels: number | null;
          no_shows: number | null;
          student_id: string | null;
          too_short: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "spot_checks_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      spot_check_tutor_tally: {
        Row: {
          active_strikes: number | null;
          email: string | null;
          emergency_counter: number | null;
          first_name: string | null;
          hours_removed: number | null;
          last_name: string | null;
          late_cancel_counter: number | null;
          late_cancel_strikes: number | null;
          tutor_id: string | null;
          tutor_no_shows: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "spot_checks_tutor_id_fkey";
            columns: ["tutor_id"];
            isOneToOne: false;
            referencedRelation: "Profiles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Functions: {
      admin_cancel_substitute_request: {
        Args: { p_note?: string; p_request_id: string };
        Returns: Json;
      };
      availability_overlap: {
        Args: { slots1: Json; slots2: Json };
        Returns: boolean;
      };
      availability_to_slots: {
        Args: { availabilities: Json[]; tz: string };
        Returns: {
          day: string;
          end_ts: string;
          start_ts: string;
        }[];
      };
      ban_profile_login: {
        Args: { p_profile_id: string; p_reason: string };
        Returns: undefined;
      };
      capture_pairing_length_snapshot: {
        Args: { p_captured_on?: string };
        Returns: number;
      };
      claim_email_change_slot: {
        Args: {
          p_max_per_day?: number;
          p_min_interval_seconds?: number;
          p_user_id: string;
        };
        Returns: string;
      };
      claim_invite_resend_slot: {
        Args: {
          p_email: string;
          p_max_per_day?: number;
          p_max_per_hour_global?: number;
          p_min_interval_seconds?: number;
        };
        Returns: string;
      };
      create_substitute_request: {
        Args: { p_reason?: string; p_session_id: string };
        Returns: Json;
      };
      data_portal_append_upload_rows: {
        Args: { p_rows: Json; p_upload_id: string };
        Returns: number;
      };
      data_portal_assistant_claim: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      data_portal_begin_upload: {
        Args: {
          p_columns: string[];
          p_filename: string;
          p_name: string;
          p_storage_path: string;
          p_title: string;
        };
        Returns: string;
      };
      data_portal_cancel_upload: {
        Args: { p_upload_id: string };
        Returns: undefined;
      };
      data_portal_dataset_preview: {
        Args: { p_limit?: number; p_name: string };
        Returns: Json;
      };
      data_portal_finish_upload: {
        Args: { p_upload_id: string };
        Returns: Json;
      };
      data_portal_list_datasets: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      data_portal_overview: {
        Args: { p_date_range: string; p_tz?: string };
        Returns: Json;
      };
      ensure_weekly_pairing_length_snapshot: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      expire_substitute_requests: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      free_hotline_tutors: {
        Args: { slot_end: string; slot_start: string };
        Returns: {
          email: string;
          tutor_id: string;
        }[];
      };
      get_admin_conversations: {
        Args: Record<PropertyKey, never>;
        Returns: {
          conversation_id: string;
          created_at: string;
          participants: Json;
        }[];
      };
      get_all_event_details_for_tutor: {
        Args: { p_tutor_id: string };
        Returns: Json;
      };
      get_all_event_hours: { Args: { input_user_id: string }; Returns: number };
      get_all_event_hours_batch: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      get_all_event_hours_batch_with_type: {
        Args: { event_type: string };
        Returns: Json;
      };
      get_all_hours_batch: { Args: Record<PropertyKey, never>; Returns: Json };
      get_all_pairing_requests: {
        Args: { p_type: string };
        Returns: {
          created_at: string;
          priority: number;
          profile: Json;
          request_id: string;
          status: string;
          type: string;
          user_id: string;
        }[];
      };
      get_all_session_hours: {
        Args: { input_user_id: string };
        Returns: number;
      };
      get_all_session_hours_batch: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      get_all_session_hours_with_student: {
        Args: { input_student_id: string; input_tutor_id: string };
        Returns: number;
      };
      get_best_match: {
        Args: {
          p_exclude_tutor_ids?: string[];
          request_id: string;
          request_type: string;
        };
        Returns: {
          match_profile: Json;
          pairing_request_id: string;
          requestor_profile: Json;
          similarity: number;
        }[];
      };
      get_best_pairing_match: {
        Args: {
          availability: Json;
          embedding: string;
          profile_id: string;
          request_id: string;
          request_type: string;
        };
        Returns: {
          matched_profile_id: string;
          pairing_request_id: string;
          similarity: number;
        }[];
      };
      get_client_admin_conversations: {
        Args: { profile_id: string };
        Returns: {
          conversation_id: string;
          participants: Json;
        }[];
      };
      get_dropoff_stats: {
        Args: { p_as_of?: string };
        Returns: {
          active: number;
          dropped: number;
          is_complete: boolean;
          month: string;
          returned: number;
          role: string;
        }[];
      };
      get_enrollment_with_profiles: {
        Args: { enrollment_uuid: string };
        Returns: {
          availability: Json;
          created_at: string;
          duration: number;
          end_date: string;
          id: string;
          meetingid: string;
          start_date: string;
          student: Json;
          student_id: string;
          summary: string;
          summer_paused: boolean;
          tutor: Json;
          tutor_id: string;
        }[];
      };
      get_enrollments_with_student_profile: {
        Args: Record<PropertyKey, never>;
        Returns: {
          availability: Json;
          created_at: string;
          duration: number;
          email: string;
          end_date: string;
          first_name: string;
          id: string;
          last_name: string;
          meetingid: string;
          profile_id: string;
          profile_user_id: string;
          start_date: string;
          student_id: string;
          summary: string;
          summer_paused: boolean;
          tutor_id: string;
        }[];
      };
      get_event_hours_range: {
        Args: {
          input_end_date: string;
          input_start_date: string;
          input_user_id: string;
        };
        Returns: number;
      };
      get_event_hours_range_batch: {
        Args: { end_date: string; start_date: string };
        Returns: Json;
      };
      get_first_overlapping_availability: {
        Args: { a: Json[]; b: Json[] };
        Returns: Json;
      };
      get_first_pairing_availability: {
        Args: { pairing_id: string };
        Returns: Json;
      };
      get_hours_range_batch: {
        Args: { end_date: string; start_date: string };
        Returns: Json;
      };
      get_monthly_session_completion_stats: {
        Args: Record<PropertyKey, never>;
        Returns: {
          month: string;
          pct_completed: number;
          total_completed: number;
          total_resolved: number;
        }[];
      };
      get_overlapping_availabilities_array: {
        Args: { a: Json[]; b: Json[] };
        Returns: Json;
      };
      get_pairing_length_history: {
        Args: { p_population?: string };
        Returns: {
          avg_days: number;
          captured_on: string;
          median_days: number;
          pairs: number;
          single_session_pairs: number;
        }[];
      };
      get_pairing_length_stats: {
        Args: Record<PropertyKey, never>;
        Returns: {
          avg_days: number;
          max_days: number;
          median_days: number;
          pairs: number;
          population: string;
          single_session_pairs: number;
        }[];
      };
      get_pairing_lengths: {
        Args: {
          p_limit?: number;
          p_offset?: number;
          p_population?: string;
          p_search?: string;
        };
        Returns: {
          days: number;
          started_on: string;
          status: string;
          student_name: string;
          tutor_name: string;
        }[];
      };
      get_pairing_logs: {
        Args: { end_time: string; start_time: string };
        Returns: {
          created_at: string;
          id: string;
          match_profile: Json;
          message: string;
          profile: Json;
          status: string;
          type: string;
        }[];
      };
      get_pairing_match: {
        Args: { match_id: string };
        Returns: {
          created_at: string;
          pairing_match_id: string;
          student: Json;
          student_id: string;
          tutor: Json;
          tutor_id: string;
        }[];
      };
      get_pairing_matches_with_profiles: {
        Args: { requestor: string };
        Returns: {
          created_at: string;
          pairing_match_id: string;
          student: Json;
          student_id: string;
          tutor: Json;
          tutor_id: string;
          tutor_status: string;
        }[];
      };
      get_pairing_requests_with_profiles: {
        Args: { requestor: string };
        Returns: {
          created_at: string;
          pairing_request_id: string;
          status: string;
          student: Json;
          student_id: string;
          tutor: Json;
          tutor_id: string;
          updated_at: string;
        }[];
      };
      get_pairing_with_profiles: {
        Args: { pairing_uuid: string };
        Returns: {
          created_at: string;
          id: string;
          student: Json;
          student_id: string;
          tutor: Json;
          tutor_id: string;
        }[];
      };
      get_period_session_completion_stats: {
        Args: { p_first_sessions_only?: boolean; p_granularity?: string };
        Returns: {
          pct_completed: number;
          period: string;
          total_completed: number;
          total_resolved: number;
        }[];
      };
      get_session_completion_stats: {
        Args: Record<PropertyKey, never>;
        Returns: {
          pct_completed: number;
          total_completed: number;
          total_resolved: number;
        }[];
      };
      get_session_hours_by_student: {
        Args: { p_tutor_id: string };
        Returns: Json;
      };
      get_session_hours_range: {
        Args: {
          input_end_date: string;
          input_start_date: string;
          input_tutor_id: string;
        };
        Returns: number;
      };
      get_session_hours_range_batch: {
        Args: { end_date: string; start_date: string };
        Returns: Json;
      };
      get_session_hours_range_with_student: {
        Args: {
          input_end_date: string;
          input_start_date: string;
          input_student_id: string;
          input_tutor_id: string;
        };
        Returns: number;
      };
      get_top_pairing_request: {
        Args: { request_type: string };
        Returns: {
          embedding: string;
          pairing_request_id: string;
          profile_id: string;
        }[];
      };
      get_total_event_hours_range: {
        Args: { end_date: string; start_date: string };
        Returns: Json;
      };
      get_total_hours: { Args: Record<PropertyKey, never>; Returns: number };
      get_total_hours_range: {
        Args: { end_date: string; start_date: string };
        Returns: number;
      };
      get_total_session_hours_range: {
        Args: { end_date: string; start_date: string };
        Returns: number;
      };
      get_tutor_sessions: {
        Args: { p_end_date: string; p_start_date: string };
        Returns: {
          first_name: string;
          last_name: string;
          session_dates: Json;
          total_sessions: number;
          tutor_id: string;
        }[];
      };
      get_tutor_sessions_with_date: {
        Args: { p_end_date: string; p_start_date: string };
        Returns: {
          first_name: string;
          last_name: string;
          total_sessions: number;
          tutor_id: string;
        }[];
      };
      get_user_by_email: { Args: { email: string }; Returns: Json };
      get_user_enrollments: {
        Args: { input_user_id: string };
        Returns: {
          availability: Json;
          created_at: string;
          duration: number;
          end_date: string;
          id: string;
          meetingId: string;
          profile_email: string;
          profile_id: string;
          profile_name: string;
          profile_user_id: string;
          start_date: string;
          student_id: string;
          summary: string;
          summer_paused: boolean;
          tutor_id: string;
        }[];
      };
      get_user_enrollments_with_profiles: {
        Args: { requestor_auth_id: string };
        Returns: {
          availability: Json;
          created_at: string;
          duration: number;
          end_date: string;
          id: string;
          meetingid: string;
          start_date: string;
          student: Json;
          summary: string;
          summer_paused: boolean;
          tutor: Json;
        }[];
      };
      get_user_enrollments_with_student_profile: {
        Args: { requestor_auth_id: string };
        Returns: {
          availability: Json;
          created_at: string;
          duration: number;
          end_date: string;
          id: string;
          meetingid: string;
          start_date: string;
          student_email: string;
          student_first_name: string;
          student_id: string;
          student_last_name: string;
          student_profile_id: string;
          student_user_id: string;
          summary: string;
          summer_paused: boolean;
          tutor_id: string;
        }[];
      };
      get_user_pairings_with_profiles: {
        Args: { requestor_auth_id: string };
        Returns: {
          created_at: string;
          id: string;
          student: Json;
          student_id: string;
          tutor: Json;
          tutor_id: string;
        }[];
      };
      normalize_availability:
        | { Args: { avail: Json; tz: string }; Returns: Json }
        | { Args: { avail: Json[]; tz: string }; Returns: Json };
      pairing_subject_priority_alignment: {
        Args: { candidate_subjects: string[]; requestor_subjects: string[] };
        Returns: number;
      };
      prepare_tutor_onboarding_deletion: {
        Args: {
          p_email: string;
          p_first_access_failure: boolean;
          p_profile_id: string;
          p_reason: string;
          p_recovery_attempted: boolean;
        };
        Returns: {
          actor_id: string;
          auth_user_id: string | null;
          completed_at: string | null;
          created_at: string;
          email: string | null;
          failure: string | null;
          first_access_failure: boolean;
          id: string;
          profile_id: string;
          reason: string;
          recovery_attempted: boolean;
          settings_id: string | null;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "tutor_deletion_audit";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      promote_student_grades: {
        Args: {
          p_created_before: string;
          p_dry_run?: boolean;
          p_school_year: number;
          p_student_id?: string;
        };
        Returns: Json;
      };
      release_email_change_slot: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      release_invite_resend_slot: {
        Args: { p_email: string };
        Returns: boolean;
      };
      save_enrollment_with_sessions: {
        Args: {
          enrollment_id: string;
          next: Json;
          previous: Json;
          session_updates: Json;
        };
        Returns: Json;
      };
      withdraw_substitute_request: {
        Args: { p_request_id: string };
        Returns: Json;
      };
    };
    Enums: {
      day_of_the_week:
        "sunday" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";
      day_of_week:
        "Sunday" | "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday";
      event_type:
        | "Sub Hotline"
        | "Tutor Referral"
        | "Additional Tutoring Hours"
        | "School Tutoring"
        | "Biweekly Meeting"
        | "Other"
        | "Marketing"
        | "Volunteer";
      pairing_status: "pending" | "accepted" | "rejected";
      profile_status: "Active" | "Inactive";
      session_frequency: "weekly" | "biweekly" | "monthly";
      session_status:
        | "Active"
        | "Complete"
        | "Cancelled"
        | "Rescheduled"
        | "Sub-Request"
        | "Expired"
        | "Standalone"
        | "Unsubmitted"
        | "Unconfirmed"
        | "Student Did Not Attend"
        | "Hour Revoked";
      substitute_request_status: "open" | "claimed" | "withdrawn" | "expired" | "cancelled";
      timezone: "EST" | "CST" | "PST" | "MST" | "MT" | "Other";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      day_of_the_week: [
        "sunday",
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
      ],
      day_of_week: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      event_type: [
        "Sub Hotline",
        "Tutor Referral",
        "Additional Tutoring Hours",
        "School Tutoring",
        "Biweekly Meeting",
        "Other",
        "Marketing",
        "Volunteer",
      ],
      pairing_status: ["pending", "accepted", "rejected"],
      profile_status: ["Active", "Inactive"],
      session_frequency: ["weekly", "biweekly", "monthly"],
      session_status: [
        "Active",
        "Complete",
        "Cancelled",
        "Rescheduled",
        "Sub-Request",
        "Expired",
        "Standalone",
        "Unsubmitted",
        "Unconfirmed",
        "Student Did Not Attend",
        "Hour Revoked",
      ],
      substitute_request_status: ["open", "claimed", "withdrawn", "expired", "cancelled"],
      timezone: ["EST", "CST", "PST", "MST", "MT", "Other"],
    },
  },
} as const;
