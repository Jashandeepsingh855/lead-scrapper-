export type LeadChannel = "whatsapp" | "call";

export type CallOutcome =
  | "none"
  | "no_answer"
  | "busy"
  | "callback"
  | "interested"
  | "not_interested";

// CRM lead row stored in Supabase
export interface CRMLead {
  id: string;
  business_name: string;
  city: string;
  niche: string;
  contact: string; // normalized phone number for WhatsApp
  msg_sent: boolean;
  replied: boolean;
  demo_sent: boolean;
  details_received: boolean;
  in_progress: boolean;
  delivered: boolean;
  quote_amount?: number;
  notes: string;
  msg_sent_at: string; // ISO string
  last_updated: string; // ISO string
  created_at?: string;
  // local / Google Maps metadata fields
  _whatsappPhone?: string;
  _pitchMessage?: string;
  _googleMapsUrl?: string;
  _category?: string;
  _rating?: number;
  _reviewsCount?: number;
  _website?: string;
  _address?: string;
  _channel?: LeadChannel;
  _called?: boolean;
  _calledAt?: string;
  _callOutcome?: CallOutcome;
}

export type CRMCheckField =
  | "msg_sent"
  | "replied"
  | "demo_sent"
  | "details_received"
  | "in_progress"
  | "delivered";

export type CRMStatusFilter =
  | "all"
  | "ready"
  | "follow_up"
  | "active_replies"
  | "in_production"
  | "completed";
