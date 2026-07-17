/**
 * Hand-written to match `supabase/migrations/*_init_schema.sql`.
 * Once the migration is applied to a live project this can be regenerated with
 * `supabase gen types typescript` (or the Supabase MCP), but the shape must stay
 * in sync with the SQL either way.
 */

export type Category =
  | 'flights'
  | 'accommodation'
  | 'food'
  | 'activities'
  | 'transport'
  | 'other';

export type TripMode = 'category' | 'route';

export interface Database {
  public: {
    Tables: {
      comparisons: {
        Row: {
          id: string;
          user_id: string;
          share_id: string;
          name: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          share_id?: string;
          name?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          share_id?: string;
          name?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      trips: {
        Row: {
          id: string;
          comparison_id: string;
          order_index: number;
          name: string | null;
          type: string | null;
          days: number | null;
          travelers: number;
          mode: TripMode;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          comparison_id: string;
          order_index?: number;
          name?: string | null;
          type?: string | null;
          days?: number | null;
          travelers?: number;
          mode?: TripMode;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          comparison_id?: string;
          order_index?: number;
          name?: string | null;
          type?: string | null;
          days?: number | null;
          travelers?: number;
          mode?: TripMode;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      stops: {
        Row: {
          id: string;
          trip_id: string;
          order_index: number;
          city: string | null;
          nights: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          trip_id: string;
          order_index?: number;
          city?: string | null;
          nights?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          trip_id?: string;
          order_index?: number;
          city?: string | null;
          nights?: number | null;
          created_at?: string;
        };
        Relationships: [];
      };
      cost_entries: {
        Row: {
          id: string;
          trip_id: string;
          stop_id: string | null;
          category: Category;
          label: string | null;
          amount: number;
          per_person: boolean;
          order_index: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          trip_id: string;
          stop_id?: string | null;
          category: Category;
          label?: string | null;
          amount?: number;
          per_person?: boolean;
          order_index?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          trip_id?: string;
          stop_id?: string | null;
          category?: Category;
          label?: string | null;
          amount?: number;
          per_person?: boolean;
          order_index?: number;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

// Convenience row aliases used across the app.
export type ComparisonRow = Database['public']['Tables']['comparisons']['Row'];
export type TripRow = Database['public']['Tables']['trips']['Row'];
export type StopRow = Database['public']['Tables']['stops']['Row'];
export type CostEntryRow = Database['public']['Tables']['cost_entries']['Row'];

/** The nested shape returned by the single comparison SELECT (§4 of the spec). */
export type TripWithChildren = TripRow & {
  stops: StopRow[];
  cost_entries: CostEntryRow[];
};

export type ComparisonWithTrips = ComparisonRow & {
  trips: TripWithChildren[];
};
