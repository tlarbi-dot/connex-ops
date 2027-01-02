
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "actions": {
                  Row: {
                    "archived": boolean,"completed_at": string | null,"created_at": string,"created_by": string | null,"description": string,"due": string | null,"exception_id": string | null,"id": string,"owner_id": string | null,"source": Database["public"]['Enums']["action_source"],"status": Database["public"]['Enums']["action_status"],"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"description": string,"due"?: string | null,"exception_id"?: string | null,"id"?: string,"owner_id"?: string | null,"source": Database["public"]['Enums']["action_source"],"status"?: Database["public"]['Enums']["action_status"],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string,"due"?: string | null,"exception_id"?: string | null,"id"?: string,"owner_id"?: string | null,"source"?: Database["public"]['Enums']["action_source"],"status"?: Database["public"]['Enums']["action_status"],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "actions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "actions_exception_id_fkey"
      columns: ["exception_id"]
isOneToOne: false
      referencedRelation: "exceptions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "actions_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "actions_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": Database["public"]['Enums']["audit_action"],"at": string,"auth_uid": string | null,"id": string,"new_values": Json | null,"old_values": Json | null,"record_id": string,"table_name": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": Database["public"]['Enums']["audit_action"],"at"?: string,"auth_uid"?: string | null,"id"?: string,"new_values"?: Json | null,"old_values"?: Json | null,"record_id": string,"table_name": string,"user_id"?: string | null
                  }
                  Update: {
                    "action"?: Database["public"]['Enums']["audit_action"],"at"?: string,"auth_uid"?: string | null,"id"?: string,"new_values"?: Json | null,"old_values"?: Json | null,"record_id"?: string,"table_name"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"cash_advance_receipts": {
                  Row: {
                    "amount": number | null,"archived": boolean,"cash_advance_id": string,"created_at": string,"created_by": string | null,"document_id": string,"id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number | null,"archived"?: boolean,"cash_advance_id": string,"created_at"?: string,"created_by"?: string | null,"document_id": string,"id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number | null,"archived"?: boolean,"cash_advance_id"?: string,"created_at"?: string,"created_by"?: string | null,"document_id"?: string,"id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_advance_receipts_cash_advance_id_fkey"
      columns: ["cash_advance_id"]
isOneToOne: false
      referencedRelation: "cash_advances"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_advance_receipts_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_advance_receipts_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_advance_receipts_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_advances": {
                  Row: {
                    "amount": number,"amount_spent": number | null,"approved_by": string | null,"archived": boolean,"balance_returned": number | null,"created_at": string,"created_by": string | null,"id": string,"issued_at": string | null,"issued_by": string | null,"officer_id": string,"purpose": string,"retire_due": string | null,"retired_at": string | null,"shipment_id": string,"status": Database["public"]['Enums']["cash_advance_status"],"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"amount_spent"?: number | null,"approved_by"?: string | null,"archived"?: boolean,"balance_returned"?: number | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"issued_at"?: string | null,"issued_by"?: string | null,"officer_id": string,"purpose": string,"retire_due"?: string | null,"retired_at"?: string | null,"shipment_id": string,"status"?: Database["public"]['Enums']["cash_advance_status"],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"amount_spent"?: number | null,"approved_by"?: string | null,"archived"?: boolean,"balance_returned"?: number | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"issued_at"?: string | null,"issued_by"?: string | null,"officer_id"?: string,"purpose"?: string,"retire_due"?: string | null,"retired_at"?: string | null,"shipment_id"?: string,"status"?: Database["public"]['Enums']["cash_advance_status"],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_advances_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_advances_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_advances_issued_by_fkey"
      columns: ["issued_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_advances_officer_id_fkey"
      columns: ["officer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_advances_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_advances_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"comments": {
                  Row: {
                    "archived": boolean,"body": string,"created_at": string,"created_by": string | null,"desk": Database["public"]['Enums']["desk"] | null,"id": string,"shipment_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"body": string,"created_at"?: string,"created_by"?: string | null,"desk"?: Database["public"]['Enums']["desk"] | null,"id"?: string,"shipment_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"body"?: string,"created_at"?: string,"created_by"?: string | null,"desk"?: Database["public"]['Enums']["desk"] | null,"id"?: string,"shipment_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "comments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "comments_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "comments_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"containers": {
                  Row: {
                    "archived": boolean,"container_no": string,"created_at": string,"created_by": string | null,"demurrage_cost": number | null,"demurrage_days": number | null,"detention_cost": number | null,"detention_days": number | null,"discharge_date": string | null,"empty_return_due": string | null,"empty_returned_at": string | null,"free_days": number | null,"free_time_end": string | null,"gated_out_at": string | null,"id": string,"released_at": string | null,"seal_no": string | null,"shipment_id": string,"size_type": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"container_no": string,"created_at"?: string,"created_by"?: string | null,"demurrage_cost"?: number | null,"demurrage_days"?: never,"detention_cost"?: number | null,"detention_days"?: never,"discharge_date"?: string | null,"empty_return_due"?: string | null,"empty_returned_at"?: string | null,"free_days"?: number | null,"free_time_end"?: never,"gated_out_at"?: string | null,"id"?: string,"released_at"?: string | null,"seal_no"?: string | null,"shipment_id": string,"size_type"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"container_no"?: string,"created_at"?: string,"created_by"?: string | null,"demurrage_cost"?: number | null,"demurrage_days"?: never,"detention_cost"?: number | null,"detention_days"?: never,"discharge_date"?: string | null,"empty_return_due"?: string | null,"empty_returned_at"?: string | null,"free_days"?: number | null,"free_time_end"?: never,"gated_out_at"?: string | null,"id"?: string,"released_at"?: string | null,"seal_no"?: string | null,"shipment_id"?: string,"size_type"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "containers_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "containers_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "containers_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"cost_lines": {
                  Row: {
                    "actual_amount": number | null,"archived": boolean,"bill_no": string | null,"billable_to_customer": boolean,"booked_on": string,"category": Database["public"]['Enums']["cost_category"],"created_at": string,"created_by": string | null,"currency": string,"description": string | null,"estimated_amount": number | null,"from_request": boolean,"fx_rate": number,"id": string,"paid_by": string | null,"paid_how": string | null,"paid_on": string | null,"payment_request_id": string | null,"shipment_id": string,"supplier": string | null,"updated_at": string,"updated_by": string | null,"variance": number | null,"variance_note": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actual_amount"?: number | null,"archived"?: boolean,"bill_no"?: string | null,"billable_to_customer"?: boolean,"booked_on"?: string,"category": Database["public"]['Enums']["cost_category"],"created_at"?: string,"created_by"?: string | null,"currency"?: string,"description"?: string | null,"estimated_amount"?: number | null,"from_request"?: boolean,"fx_rate"?: number,"id"?: string,"paid_by"?: string | null,"paid_how"?: string | null,"paid_on"?: string | null,"payment_request_id"?: string | null,"shipment_id": string,"supplier"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"variance"?: never,"variance_note"?: string | null
                  }
                  Update: {
                    "actual_amount"?: number | null,"archived"?: boolean,"bill_no"?: string | null,"billable_to_customer"?: boolean,"booked_on"?: string,"category"?: Database["public"]['Enums']["cost_category"],"created_at"?: string,"created_by"?: string | null,"currency"?: string,"description"?: string | null,"estimated_amount"?: number | null,"from_request"?: boolean,"fx_rate"?: number,"id"?: string,"paid_by"?: string | null,"paid_how"?: string | null,"paid_on"?: string | null,"payment_request_id"?: string | null,"shipment_id"?: string,"supplier"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"variance"?: never,"variance_note"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cost_lines_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cost_lines_paid_by_fkey"
      columns: ["paid_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cost_lines_payment_request_id_fkey"
      columns: ["payment_request_id"]
isOneToOne: false
      referencedRelation: "payment_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cost_lines_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cost_lines_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_receipts": {
                  Row: {
                    "amount": number,"archived": boolean,"created_at": string,"created_by": string | null,"currency": string,"fx_rate": number,"id": string,"received_on": string,"reference": string | null,"shipment_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"fx_rate"?: number,"id"?: string,"received_on"?: string,"reference"?: string | null,"shipment_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"fx_rate"?: number,"id"?: string,"received_on"?: string,"reference"?: string | null,"shipment_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_receipts_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_receipts_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_receipts_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"customers": {
                  Row: {
                    "address": string | null,"aliases": (string)[],"archived": boolean,"contact_person": string | null,"created_at": string,"created_by": string | null,"credit_agreed_days": number,"credit_terms_days": number,"disbursement_pct": number | null,"email": string | null,"free_days": number | null,"id": string,"name": string,"notes": string | null,"phone": string | null,"prepayment_required": boolean,"rate_card": NonNullable<Json>,"risk_rating": Database["public"]['Enums']["risk_rating"],"tin": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"aliases"?: (string)[],"archived"?: boolean,"contact_person"?: string | null,"created_at"?: string,"created_by"?: string | null,"credit_agreed_days"?: number,"credit_terms_days"?: number,"disbursement_pct"?: number | null,"email"?: string | null,"free_days"?: number | null,"id"?: string,"name": string,"notes"?: string | null,"phone"?: string | null,"prepayment_required"?: boolean,"rate_card"?: NonNullable<Json>,"risk_rating"?: Database["public"]['Enums']["risk_rating"],"tin"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"aliases"?: (string)[],"archived"?: boolean,"contact_person"?: string | null,"created_at"?: string,"created_by"?: string | null,"credit_agreed_days"?: number,"credit_terms_days"?: number,"disbursement_pct"?: number | null,"email"?: string | null,"free_days"?: number | null,"id"?: string,"name"?: string,"notes"?: string | null,"phone"?: string | null,"prepayment_required"?: boolean,"rate_card"?: NonNullable<Json>,"risk_rating"?: Database["public"]['Enums']["risk_rating"],"tin"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "customers_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customers_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"document_custody": {
                  Row: {
                    "archived": boolean,"created_at": string,"created_by": string | null,"document_id": string,"id": string,"purpose": string,"returned_at": string | null,"taken_at": string,"taken_by": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"document_id": string,"id"?: string,"purpose": string,"returned_at"?: string | null,"taken_at"?: string,"taken_by": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"document_id"?: string,"id"?: string,"purpose"?: string,"returned_at"?: string | null,"taken_at"?: string,"taken_by"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "document_custody_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_custody_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_custody_taken_by_fkey"
      columns: ["taken_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_custody_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"documents": {
                  Row: {
                    "archived": boolean,"created_at": string,"created_by": string | null,"doc_type": Database["public"]['Enums']["document_type"],"extracted": Json | null,"file_name": string | null,"file_path": string | null,"file_size": number | null,"id": string,"is_original": boolean,"received_at": string | null,"rejection_reason": string | null,"sha256": string | null,"shipment_id": string | null,"status": Database["public"]['Enums']["document_status"],"updated_at": string,"updated_by": string | null,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"doc_type": Database["public"]['Enums']["document_type"],"extracted"?: Json | null,"file_name"?: string | null,"file_path"?: string | null,"file_size"?: number | null,"id"?: string,"is_original"?: boolean,"received_at"?: string | null,"rejection_reason"?: string | null,"sha256"?: string | null,"shipment_id"?: string | null,"status"?: Database["public"]['Enums']["document_status"],"updated_at"?: string,"updated_by"?: string | null,"uploaded_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"doc_type"?: Database["public"]['Enums']["document_type"],"extracted"?: Json | null,"file_name"?: string | null,"file_path"?: string | null,"file_size"?: number | null,"id"?: string,"is_original"?: boolean,"received_at"?: string | null,"rejection_reason"?: string | null,"sha256"?: string | null,"shipment_id"?: string | null,"status"?: Database["public"]['Enums']["document_status"],"updated_at"?: string,"updated_by"?: string | null,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "documents_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"exceptions": {
                  Row: {
                    "archived": boolean,"cost_impact": number | null,"created_at": string,"created_by": string | null,"description": string,"due": string | null,"escalation_level": number,"id": string,"owner_id": string | null,"raised_by": string | null,"resolution": string | null,"resolved_at": string | null,"root_cause": Database["public"]['Enums']["root_cause"] | null,"shipment_id": string | null,"type": Database["public"]['Enums']["exception_type"],"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"cost_impact"?: number | null,"created_at"?: string,"created_by"?: string | null,"description": string,"due"?: string | null,"escalation_level"?: number,"id"?: string,"owner_id"?: string | null,"raised_by"?: string | null,"resolution"?: string | null,"resolved_at"?: string | null,"root_cause"?: Database["public"]['Enums']["root_cause"] | null,"shipment_id"?: string | null,"type": Database["public"]['Enums']["exception_type"],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"cost_impact"?: number | null,"created_at"?: string,"created_by"?: string | null,"description"?: string,"due"?: string | null,"escalation_level"?: number,"id"?: string,"owner_id"?: string | null,"raised_by"?: string | null,"resolution"?: string | null,"resolved_at"?: string | null,"root_cause"?: Database["public"]['Enums']["root_cause"] | null,"shipment_id"?: string | null,"type"?: Database["public"]['Enums']["exception_type"],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "exceptions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exceptions_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exceptions_raised_by_fkey"
      columns: ["raised_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exceptions_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exceptions_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"handovers": {
                  Row: {
                    "archived": boolean,"checklist": NonNullable<Json>,"correction_owner_id": string | null,"created_at": string,"created_by": string | null,"from_user": string,"handed_at": string,"id": string,"missing_items": string | null,"received_confirmed_at": string | null,"resubmission_due": string | null,"shipment_id": string,"to_user": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"checklist"?: NonNullable<Json>,"correction_owner_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"from_user": string,"handed_at"?: string,"id"?: string,"missing_items"?: string | null,"received_confirmed_at"?: string | null,"resubmission_due"?: string | null,"shipment_id": string,"to_user": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"checklist"?: NonNullable<Json>,"correction_owner_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"from_user"?: string,"handed_at"?: string,"id"?: string,"missing_items"?: string | null,"received_confirmed_at"?: string | null,"resubmission_due"?: string | null,"shipment_id"?: string,"to_user"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "handovers_correction_owner_id_fkey"
      columns: ["correction_owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "handovers_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "handovers_from_user_fkey"
      columns: ["from_user"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "handovers_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "handovers_to_user_fkey"
      columns: ["to_user"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "handovers_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"import_runs": {
                  Row: {
                    "archived": boolean,"created_at": string,"created_by": string | null,"file_name": string,"files_created": number,"files_skipped": number,"files_updated": number,"id": string,"updated_at": string,"updated_by": string | null,"warnings": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"file_name": string,"files_created"?: number,"files_skipped"?: number,"files_updated"?: number,"id"?: string,"updated_at"?: string,"updated_by"?: string | null,"warnings"?: NonNullable<Json>
                  }
                  Update: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"file_name"?: string,"files_created"?: number,"files_skipped"?: number,"files_updated"?: number,"id"?: string,"updated_at"?: string,"updated_by"?: string | null,"warnings"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "import_runs_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "import_runs_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"invoices": {
                  Row: {
                    "amount": number,"amount_paid": number,"archived": boolean,"created_at": string,"created_by": string | null,"currency": string,"disbursement_fee": number,"due_date": string | null,"fx_rate": number,"id": string,"invoice_date": string,"invoice_no": string,"paid_at": string | null,"refund_amount": number,"shipment_id": string,"status": Database["public"]['Enums']["invoice_status"],"updated_at": string,"updated_by": string | null,"vat_amount": number,"vat_pct": number
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"amount_paid"?: number,"archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"disbursement_fee"?: number,"due_date"?: string | null,"fx_rate"?: number,"id"?: string,"invoice_date"?: string,"invoice_no": string,"paid_at"?: string | null,"refund_amount"?: number,"shipment_id": string,"status"?: Database["public"]['Enums']["invoice_status"],"updated_at"?: string,"updated_by"?: string | null,"vat_amount"?: number,"vat_pct"?: number
                  }
                  Update: {
                    "amount"?: number,"amount_paid"?: number,"archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"disbursement_fee"?: number,"due_date"?: string | null,"fx_rate"?: number,"id"?: string,"invoice_date"?: string,"invoice_no"?: string,"paid_at"?: string | null,"refund_amount"?: number,"shipment_id"?: string,"status"?: Database["public"]['Enums']["invoice_status"],"updated_at"?: string,"updated_by"?: string | null,"vat_amount"?: number,"vat_pct"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoices_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"limit_requests": {
                  Row: {
                    "archived": boolean,"cost_line_id": string | null,"created_at": string,"created_by": string | null,"customer_id": string | null,"decided_at": string | null,"decided_by": string | null,"id": string,"invoice_id": string | null,"kind": string,"measure": number,"new_value": NonNullable<Json>,"old_value": NonNullable<Json>,"reason": string | null,"requested_by": string | null,"shipment_id": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"cost_line_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"invoice_id"?: string | null,"kind": string,"measure": number,"new_value"?: NonNullable<Json>,"old_value"?: NonNullable<Json>,"reason"?: string | null,"requested_by"?: string | null,"shipment_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"cost_line_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"invoice_id"?: string | null,"kind"?: string,"measure"?: number,"new_value"?: NonNullable<Json>,"old_value"?: NonNullable<Json>,"reason"?: string | null,"requested_by"?: string | null,"shipment_id"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "limit_requests_cost_line_id_fkey"
      columns: ["cost_line_id"]
isOneToOne: false
      referencedRelation: "cost_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "limit_requests_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "limit_requests_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "limit_requests_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "limit_requests_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "limit_requests_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "limit_requests_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "limit_requests_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"management_reports": {
                  Row: {
                    "archived": boolean,"created_at": string,"created_by": string | null,"currency": string,"figures": NonNullable<Json>,"id": string,"period": string,"report": NonNullable<Json>,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"currency": string,"figures": NonNullable<Json>,"id"?: string,"period": string,"report": NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"figures"?: NonNullable<Json>,"id"?: string,"period"?: string,"report"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "management_reports_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "management_reports_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"milestones": {
                  Row: {
                    "archived": boolean,"changed_at": string,"changed_by": string | null,"created_at": string,"created_by": string | null,"evidence_file_id": string | null,"id": string,"note": string | null,"shipment_id": string,"stage": number | null,"status_from": Database["public"]['Enums']["shipment_status"] | null,"status_to": Database["public"]['Enums']["shipment_status"],"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"changed_at"?: string,"changed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"evidence_file_id"?: string | null,"id"?: string,"note"?: string | null,"shipment_id": string,"stage"?: never,"status_from"?: Database["public"]['Enums']["shipment_status"] | null,"status_to": Database["public"]['Enums']["shipment_status"],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"changed_at"?: string,"changed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"evidence_file_id"?: string | null,"id"?: string,"note"?: string | null,"shipment_id"?: string,"stage"?: never,"status_from"?: Database["public"]['Enums']["shipment_status"] | null,"status_to"?: Database["public"]['Enums']["shipment_status"],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "milestones_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "milestones_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "milestones_evidence_file_id_fkey"
      columns: ["evidence_file_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "milestones_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "milestones_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_requests": {
                  Row: {
                    "amount": number,"approved_at": string | null,"approved_by": string | null,"archived": boolean,"consequence_if_late": string | null,"cost_category": Database["public"]['Enums']["cost_category"] | null,"cost_line_id": string | null,"created_at": string,"created_by": string | null,"currency": string,"deadline": string | null,"fx_rate": number,"id": string,"paid_at": string | null,"paid_by": string | null,"payee": string,"payee_type": Database["public"]['Enums']["payee_type"],"payment_method": string | null,"priority": Database["public"]['Enums']["priority"],"receipt_doc_id": string | null,"rejected_reason": string | null,"requested_at": string | null,"requested_by": string | null,"shipment_id": string,"status": Database["public"]['Enums']["payment_status"],"supporting_doc_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"approved_at"?: string | null,"approved_by"?: string | null,"archived"?: boolean,"consequence_if_late"?: string | null,"cost_category"?: Database["public"]['Enums']["cost_category"] | null,"cost_line_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"deadline"?: string | null,"fx_rate"?: number,"id"?: string,"paid_at"?: string | null,"paid_by"?: string | null,"payee": string,"payee_type": Database["public"]['Enums']["payee_type"],"payment_method"?: string | null,"priority"?: Database["public"]['Enums']["priority"],"receipt_doc_id"?: string | null,"rejected_reason"?: string | null,"requested_at"?: string | null,"requested_by"?: string | null,"shipment_id": string,"status"?: Database["public"]['Enums']["payment_status"],"supporting_doc_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"approved_at"?: string | null,"approved_by"?: string | null,"archived"?: boolean,"consequence_if_late"?: string | null,"cost_category"?: Database["public"]['Enums']["cost_category"] | null,"cost_line_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"deadline"?: string | null,"fx_rate"?: number,"id"?: string,"paid_at"?: string | null,"paid_by"?: string | null,"payee"?: string,"payee_type"?: Database["public"]['Enums']["payee_type"],"payment_method"?: string | null,"priority"?: Database["public"]['Enums']["priority"],"receipt_doc_id"?: string | null,"rejected_reason"?: string | null,"requested_at"?: string | null,"requested_by"?: string | null,"shipment_id"?: string,"status"?: Database["public"]['Enums']["payment_status"],"supporting_doc_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_requests_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_requests_cost_line_id_fkey"
      columns: ["cost_line_id"]
isOneToOne: false
      referencedRelation: "cost_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_requests_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_requests_paid_by_fkey"
      columns: ["paid_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_requests_receipt_doc_id_fkey"
      columns: ["receipt_doc_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_requests_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_requests_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_requests_supporting_doc_id_fkey"
      columns: ["supporting_doc_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_requests_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "active": boolean,"archived": boolean,"created_at": string,"created_by": string | null,"desk": Database["public"]['Enums']["desk"] | null,"email": string | null,"full_name": string,"id": string,"line_manager_id": string | null,"phone": string | null,"role": Database["public"]['Enums']["user_role"],"updated_at": string,"updated_by": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"desk"?: Database["public"]['Enums']["desk"] | null,"email"?: string | null,"full_name": string,"id"?: string,"line_manager_id"?: string | null,"phone"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"desk"?: Database["public"]['Enums']["desk"] | null,"email"?: string | null,"full_name"?: string,"id"?: string,"line_manager_id"?: string | null,"phone"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"updated_at"?: string,"updated_by"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profiles_line_manager_id_fkey"
      columns: ["line_manager_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profiles_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"quotation_followups": {
                  Row: {
                    "archived": boolean,"created_at": string,"created_by": string | null,"done_on": string,"how": string,"id": string,"next_on": string | null,"note": string,"quotation_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"done_on"?: string,"how": string,"id"?: string,"next_on"?: string | null,"note": string,"quotation_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"done_on"?: string,"how"?: string,"id"?: string,"next_on"?: string | null,"note"?: string,"quotation_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "quotation_followups_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotation_followups_quotation_id_fkey"
      columns: ["quotation_id"]
isOneToOne: false
      referencedRelation: "quotations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotation_followups_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"quotations": {
                  Row: {
                    "archived": boolean,"cargo": string | null,"client": string,"contact": string | null,"cost_total": number,"created_at": string,"created_by": string | null,"currency": string,"customer_id": string | null,"decided_note": string | null,"decided_on": string | null,"email": string | null,"follow_up_on": string | null,"fx_rate": number,"id": string,"incoterm": string | null,"lines": NonNullable<Json>,"notes": string | null,"officer_id": string | null,"phone": string | null,"price_total": number,"quote_no": string,"requested_on": string,"revision": number,"route_from": string | null,"route_to": string | null,"sent_on": string | null,"service": string | null,"status": string,"tax_pct": number,"tax_total": number,"terms": string | null,"updated_at": string,"updated_by": string | null,"valid_until": string | null,"volume": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"cargo"?: string | null,"client": string,"contact"?: string | null,"cost_total"?: number,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"customer_id"?: string | null,"decided_note"?: string | null,"decided_on"?: string | null,"email"?: string | null,"follow_up_on"?: string | null,"fx_rate"?: number,"id"?: string,"incoterm"?: string | null,"lines"?: NonNullable<Json>,"notes"?: string | null,"officer_id"?: string | null,"phone"?: string | null,"price_total"?: number,"quote_no": string,"requested_on"?: string,"revision"?: number,"route_from"?: string | null,"route_to"?: string | null,"sent_on"?: string | null,"service"?: string | null,"status"?: string,"tax_pct"?: number,"tax_total"?: number,"terms"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"valid_until"?: string | null,"volume"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"cargo"?: string | null,"client"?: string,"contact"?: string | null,"cost_total"?: number,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"customer_id"?: string | null,"decided_note"?: string | null,"decided_on"?: string | null,"email"?: string | null,"follow_up_on"?: string | null,"fx_rate"?: number,"id"?: string,"incoterm"?: string | null,"lines"?: NonNullable<Json>,"notes"?: string | null,"officer_id"?: string | null,"phone"?: string | null,"price_total"?: number,"quote_no"?: string,"requested_on"?: string,"revision"?: number,"route_from"?: string | null,"route_to"?: string | null,"sent_on"?: string | null,"service"?: string | null,"status"?: string,"tax_pct"?: number,"tax_total"?: number,"terms"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"valid_until"?: string | null,"volume"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "quotations_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotations_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotations_officer_id_fkey"
      columns: ["officer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotations_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rate_suppliers": {
                  Row: {
                    "archived": boolean,"contact": string | null,"country": string | null,"created_at": string,"created_by": string | null,"email": string | null,"id": string,"kind": string,"name": string,"notes": string | null,"phone": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"contact"?: string | null,"country"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"kind"?: string,"name": string,"notes"?: string | null,"phone"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"contact"?: string | null,"country"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"kind"?: string,"name"?: string,"notes"?: string | null,"phone"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "rate_suppliers_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rate_suppliers_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"settings": {
                  Row: {
                    "archived": boolean,"created_at": string,"created_by": string | null,"description": string | null,"id": string,"key": string,"updated_at": string,"updated_by": string | null,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"key": string,"updated_at"?: string,"updated_by"?: string | null,"value": NonNullable<Json>
                  }
                  Update: {
                    "archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"key"?: string,"updated_at"?: string,"updated_by"?: string | null,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "settings_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"shipment_steps": {
                  Row: {
                    "archived": boolean,"completed_at": string | null,"completed_by": string | null,"created_at": string,"created_by": string | null,"id": string,"note": string | null,"shipment_id": string,"skipped": boolean,"started_at": string | null,"started_by": string | null,"step": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string | null,"shipment_id": string,"skipped"?: boolean,"started_at"?: string | null,"started_by"?: string | null,"step": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string | null,"shipment_id"?: string,"skipped"?: boolean,"started_at"?: string | null,"started_by"?: string | null,"step"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "shipment_steps_completed_by_fkey"
      columns: ["completed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shipment_steps_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shipment_steps_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shipment_steps_started_by_fkey"
      columns: ["started_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shipment_steps_step_fkey"
      columns: ["step"]
isOneToOne: false
      referencedRelation: "work_steps"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "shipment_steps_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"shipments": {
                  Row: {
                    "actual_cost": number | null,"archived": boolean,"assigned_officer_id": string | null,"ata": string | null,"bl_or_awb_no": string | null,"blocked_at": string | null,"blocked_reason": string | null,"boe_assessed_on": string | null,"boe_status": string | null,"boe_submitted_on": string | null,"cargo_description": string | null,"cif_value": number | null,"cleared_on": string | null,"closed_at": string | null,"container_spec": string | null,"created_at": string,"created_by": string | null,"currency": string,"customer_id": string,"declaration_no": string | null,"delay_cargo": string | null,"delay_clearance": string | null,"delay_customs": string | null,"delay_line": string | null,"delay_money": string | null,"delay_permits": string | null,"delay_reason": string | null,"delay_terminal": string | null,"delivered_at": string | null,"desk_lead_id": string | null,"disbursement_fee": number | null,"do_no": string | null,"do_requested_on": string | null,"do_valid_until": string | null,"duty_paid_on": string | null,"estimated_cost": number | null,"eta": string | null,"etd": string | null,"exemption_applied_on": string | null,"exemption_approved_on": string | null,"exemption_status": string | null,"fee_lines": Json | null,"file_ref": string,"free_days": number | null,"fx_rate": number,"hs_codes": (string)[],"icums_checked_at": string | null,"icums_status": string | null,"id": string,"invoice_sent_on": string | null,"invoiced_amount": number | null,"invoiced_at": string | null,"last_activity_at": string,"line_paid_on": string | null,"line_requested_on": string | null,"margin": number | null,"mode": Database["public"]['Enums']["transport_mode"] | null,"next_action": string | null,"next_action_auto": boolean,"next_action_due": string | null,"next_action_owner_id": string | null,"next_step": string | null,"opened_on": string | null,"operation_date": string | null,"packages": number | null,"permit_agencies": string | null,"permit_status": string | null,"permits": Json | null,"permits_applied_on": string | null,"permits_approved_on": string | null,"port_of_discharge": string | null,"port_of_loading": string | null,"pre_alert_on": string | null,"price_manual": boolean,"quote_by": string | null,"quoted_amount": number | null,"regime": string | null,"register_no": string | null,"register_remarks": string | null,"register_status": string | null,"service_type": Database["public"]['Enums']["service_type"],"shipper": string | null,"shipping_line_or_airline": string | null,"status": Database["public"]['Enums']["shipment_status"],"status_evidence_id": string | null,"status_note": string | null,"terminal_paid_on": string | null,"terminal_requested_on": string | null,"teu": number | null,"truck_delay_days": number | null,"trucks_received_on": string | null,"trucks_requested_on": string | null,"ucl_cleared_on": string | null,"ucl_on": string | null,"updated_at": string,"updated_by": string | null,"vessel_or_flight": string | null,"voyage": string | null,"waiting_on": string | null,"weight_kg": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actual_cost"?: number | null,"archived"?: boolean,"assigned_officer_id"?: string | null,"ata"?: string | null,"bl_or_awb_no"?: string | null,"blocked_at"?: string | null,"blocked_reason"?: string | null,"boe_assessed_on"?: string | null,"boe_status"?: string | null,"boe_submitted_on"?: string | null,"cargo_description"?: string | null,"cif_value"?: number | null,"cleared_on"?: string | null,"closed_at"?: string | null,"container_spec"?: string | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"customer_id": string,"declaration_no"?: string | null,"delay_cargo"?: string | null,"delay_clearance"?: string | null,"delay_customs"?: string | null,"delay_line"?: string | null,"delay_money"?: string | null,"delay_permits"?: string | null,"delay_reason"?: string | null,"delay_terminal"?: string | null,"delivered_at"?: string | null,"desk_lead_id"?: string | null,"disbursement_fee"?: number | null,"do_no"?: string | null,"do_requested_on"?: string | null,"do_valid_until"?: string | null,"duty_paid_on"?: string | null,"estimated_cost"?: number | null,"eta"?: string | null,"etd"?: string | null,"exemption_applied_on"?: string | null,"exemption_approved_on"?: string | null,"exemption_status"?: string | null,"fee_lines"?: Json | null,"file_ref": string,"free_days"?: number | null,"fx_rate"?: number,"hs_codes"?: (string)[],"icums_checked_at"?: string | null,"icums_status"?: string | null,"id"?: string,"invoice_sent_on"?: string | null,"invoiced_amount"?: number | null,"invoiced_at"?: string | null,"last_activity_at"?: string,"line_paid_on"?: string | null,"line_requested_on"?: string | null,"margin"?: never,"mode"?: Database["public"]['Enums']["transport_mode"] | null,"next_action"?: string | null,"next_action_auto"?: boolean,"next_action_due"?: string | null,"next_action_owner_id"?: string | null,"next_step"?: string | null,"opened_on"?: string | null,"operation_date"?: string | null,"packages"?: number | null,"permit_agencies"?: string | null,"permit_status"?: string | null,"permits"?: Json | null,"permits_applied_on"?: string | null,"permits_approved_on"?: string | null,"port_of_discharge"?: string | null,"port_of_loading"?: string | null,"pre_alert_on"?: string | null,"price_manual"?: boolean,"quote_by"?: string | null,"quoted_amount"?: number | null,"regime"?: string | null,"register_no"?: string | null,"register_remarks"?: string | null,"register_status"?: string | null,"service_type": Database["public"]['Enums']["service_type"],"shipper"?: string | null,"shipping_line_or_airline"?: string | null,"status"?: Database["public"]['Enums']["shipment_status"],"status_evidence_id"?: string | null,"status_note"?: string | null,"terminal_paid_on"?: string | null,"terminal_requested_on"?: string | null,"teu"?: number | null,"truck_delay_days"?: number | null,"trucks_received_on"?: string | null,"trucks_requested_on"?: string | null,"ucl_cleared_on"?: string | null,"ucl_on"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"vessel_or_flight"?: string | null,"voyage"?: string | null,"waiting_on"?: string | null,"weight_kg"?: number | null
                  }
                  Update: {
                    "actual_cost"?: number | null,"archived"?: boolean,"assigned_officer_id"?: string | null,"ata"?: string | null,"bl_or_awb_no"?: string | null,"blocked_at"?: string | null,"blocked_reason"?: string | null,"boe_assessed_on"?: string | null,"boe_status"?: string | null,"boe_submitted_on"?: string | null,"cargo_description"?: string | null,"cif_value"?: number | null,"cleared_on"?: string | null,"closed_at"?: string | null,"container_spec"?: string | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"customer_id"?: string,"declaration_no"?: string | null,"delay_cargo"?: string | null,"delay_clearance"?: string | null,"delay_customs"?: string | null,"delay_line"?: string | null,"delay_money"?: string | null,"delay_permits"?: string | null,"delay_reason"?: string | null,"delay_terminal"?: string | null,"delivered_at"?: string | null,"desk_lead_id"?: string | null,"disbursement_fee"?: number | null,"do_no"?: string | null,"do_requested_on"?: string | null,"do_valid_until"?: string | null,"duty_paid_on"?: string | null,"estimated_cost"?: number | null,"eta"?: string | null,"etd"?: string | null,"exemption_applied_on"?: string | null,"exemption_approved_on"?: string | null,"exemption_status"?: string | null,"fee_lines"?: Json | null,"file_ref"?: string,"free_days"?: number | null,"fx_rate"?: number,"hs_codes"?: (string)[],"icums_checked_at"?: string | null,"icums_status"?: string | null,"id"?: string,"invoice_sent_on"?: string | null,"invoiced_amount"?: number | null,"invoiced_at"?: string | null,"last_activity_at"?: string,"line_paid_on"?: string | null,"line_requested_on"?: string | null,"margin"?: never,"mode"?: Database["public"]['Enums']["transport_mode"] | null,"next_action"?: string | null,"next_action_auto"?: boolean,"next_action_due"?: string | null,"next_action_owner_id"?: string | null,"next_step"?: string | null,"opened_on"?: string | null,"operation_date"?: string | null,"packages"?: number | null,"permit_agencies"?: string | null,"permit_status"?: string | null,"permits"?: Json | null,"permits_applied_on"?: string | null,"permits_approved_on"?: string | null,"port_of_discharge"?: string | null,"port_of_loading"?: string | null,"pre_alert_on"?: string | null,"price_manual"?: boolean,"quote_by"?: string | null,"quoted_amount"?: number | null,"regime"?: string | null,"register_no"?: string | null,"register_remarks"?: string | null,"register_status"?: string | null,"service_type"?: Database["public"]['Enums']["service_type"],"shipper"?: string | null,"shipping_line_or_airline"?: string | null,"status"?: Database["public"]['Enums']["shipment_status"],"status_evidence_id"?: string | null,"status_note"?: string | null,"terminal_paid_on"?: string | null,"terminal_requested_on"?: string | null,"teu"?: number | null,"truck_delay_days"?: number | null,"trucks_received_on"?: string | null,"trucks_requested_on"?: string | null,"ucl_cleared_on"?: string | null,"ucl_on"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"vessel_or_flight"?: string | null,"voyage"?: string | null,"waiting_on"?: string | null,"weight_kg"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "shipments_assigned_officer_id_fkey"
      columns: ["assigned_officer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shipments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shipments_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shipments_desk_lead_id_fkey"
      columns: ["desk_lead_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shipments_next_action_owner_id_fkey"
      columns: ["next_action_owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shipments_quote_by_fkey"
      columns: ["quote_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shipments_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"supplier_rates": {
                  Row: {
                    "archived": boolean,"asked_on": string,"created_at": string,"created_by": string | null,"currency": string,"id": string,"incoterm": string | null,"lines": NonNullable<Json>,"notes": string | null,"quotation_id": string,"received_on": string | null,"status": string,"supplier_id": string,"total": number,"transit": string | null,"updated_at": string,"updated_by": string | null,"valid_until": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"asked_on"?: string,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"id"?: string,"incoterm"?: string | null,"lines"?: NonNullable<Json>,"notes"?: string | null,"quotation_id": string,"received_on"?: string | null,"status"?: string,"supplier_id": string,"total"?: number,"transit"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"valid_until"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"asked_on"?: string,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"id"?: string,"incoterm"?: string | null,"lines"?: NonNullable<Json>,"notes"?: string | null,"quotation_id"?: string,"received_on"?: string | null,"status"?: string,"supplier_id"?: string,"total"?: number,"transit"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"valid_until"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "supplier_rates_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_rates_quotation_id_fkey"
      columns: ["quotation_id"]
isOneToOne: false
      referencedRelation: "quotations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_rates_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "rate_suppliers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_rates_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"transport_jobs": {
                  Row: {
                    "archived": boolean,"container_id": string | null,"created_at": string,"created_by": string | null,"delivered_at": string | null,"delivery_address": string | null,"driver_name": string | null,"driver_phone": string | null,"id": string,"pickup_at": string | null,"pod_doc_id": string | null,"rate": number | null,"shipment_id": string,"status": Database["public"]['Enums']["transport_status"],"transporter": string,"truck_no": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"container_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivered_at"?: string | null,"delivery_address"?: string | null,"driver_name"?: string | null,"driver_phone"?: string | null,"id"?: string,"pickup_at"?: string | null,"pod_doc_id"?: string | null,"rate"?: number | null,"shipment_id": string,"status"?: Database["public"]['Enums']["transport_status"],"transporter": string,"truck_no"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"container_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"delivered_at"?: string | null,"delivery_address"?: string | null,"driver_name"?: string | null,"driver_phone"?: string | null,"id"?: string,"pickup_at"?: string | null,"pod_doc_id"?: string | null,"rate"?: number | null,"shipment_id"?: string,"status"?: Database["public"]['Enums']["transport_status"],"transporter"?: string,"truck_no"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "transport_jobs_container_id_fkey"
      columns: ["container_id"]
isOneToOne: false
      referencedRelation: "container_status"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "transport_jobs_container_id_fkey"
      columns: ["container_id"]
isOneToOne: false
      referencedRelation: "containers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "transport_jobs_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "transport_jobs_pod_doc_id_fkey"
      columns: ["pod_doc_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "transport_jobs_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "transport_jobs_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"warehouse_movements": {
                  Row: {
                    "archived": boolean,"condition_notes": string | null,"created_at": string,"created_by": string | null,"customer_id": string,"handled_by": string | null,"id": string,"item": string,"location": string | null,"moved_at": string,"movement_type": Database["public"]['Enums']["movement_type"],"photo_file_id": string | null,"quantity": number,"shipment_id": string | null,"unit": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"condition_notes"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id": string,"handled_by"?: string | null,"id"?: string,"item": string,"location"?: string | null,"moved_at"?: string,"movement_type": Database["public"]['Enums']["movement_type"],"photo_file_id"?: string | null,"quantity": number,"shipment_id"?: string | null,"unit"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived"?: boolean,"condition_notes"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string,"handled_by"?: string | null,"id"?: string,"item"?: string,"location"?: string | null,"moved_at"?: string,"movement_type"?: Database["public"]['Enums']["movement_type"],"photo_file_id"?: string | null,"quantity"?: number,"shipment_id"?: string | null,"unit"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "warehouse_movements_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "warehouse_movements_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "warehouse_movements_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "warehouse_movements_photo_file_id_fkey"
      columns: ["photo_file_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "warehouse_movements_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "warehouse_movements_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"waybills": {
                  Row: {
                    "archived": boolean,"bl_no": string | null,"client": string | null,"client_ref": string | null,"conditions": (string)[],"container_id": string | null,"container_no": string | null,"container_no_2": string | null,"container_size": string | null,"created_at": string,"created_by": string | null,"declaration_no": string | null,"delivery_address": string | null,"delivery_date": string,"discharge_point": string | null,"driver_id_no": string | null,"driver_name": string | null,"driver_phone": string | null,"id": string,"items": NonNullable<Json>,"job_ref": string | null,"officer_name": string | null,"received_by": string | null,"receiver": string | null,"receiver_contact": string | null,"receiver_phone": string | null,"release_date": string | null,"remarks": string | null,"seal_arrival": string | null,"seal_departure": string | null,"shipment_id": string,"shipper": string | null,"signed_doc_id": string | null,"status": string,"terminal": string | null,"transport_job_id": string | null,"transporter": string | null,"truck_no": string | null,"updated_at": string,"updated_by": string | null,"vessel": string | null,"waybill_no": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived"?: boolean,"bl_no"?: string | null,"client"?: string | null,"client_ref"?: string | null,"conditions"?: (string)[],"container_id"?: string | null,"container_no"?: string | null,"container_no_2"?: string | null,"container_size"?: string | null,"created_at"?: string,"created_by"?: string | null,"declaration_no"?: string | null,"delivery_address"?: string | null,"delivery_date"?: string,"discharge_point"?: string | null,"driver_id_no"?: string | null,"driver_name"?: string | null,"driver_phone"?: string | null,"id"?: string,"items"?: NonNullable<Json>,"job_ref"?: string | null,"officer_name"?: string | null,"received_by"?: string | null,"receiver"?: string | null,"receiver_contact"?: string | null,"receiver_phone"?: string | null,"release_date"?: string | null,"remarks"?: string | null,"seal_arrival"?: string | null,"seal_departure"?: string | null,"shipment_id": string,"shipper"?: string | null,"signed_doc_id"?: string | null,"status"?: string,"terminal"?: string | null,"transport_job_id"?: string | null,"transporter"?: string | null,"truck_no"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"vessel"?: string | null,"waybill_no": string
                  }
                  Update: {
                    "archived"?: boolean,"bl_no"?: string | null,"client"?: string | null,"client_ref"?: string | null,"conditions"?: (string)[],"container_id"?: string | null,"container_no"?: string | null,"container_no_2"?: string | null,"container_size"?: string | null,"created_at"?: string,"created_by"?: string | null,"declaration_no"?: string | null,"delivery_address"?: string | null,"delivery_date"?: string,"discharge_point"?: string | null,"driver_id_no"?: string | null,"driver_name"?: string | null,"driver_phone"?: string | null,"id"?: string,"items"?: NonNullable<Json>,"job_ref"?: string | null,"officer_name"?: string | null,"received_by"?: string | null,"receiver"?: string | null,"receiver_contact"?: string | null,"receiver_phone"?: string | null,"release_date"?: string | null,"remarks"?: string | null,"seal_arrival"?: string | null,"seal_departure"?: string | null,"shipment_id"?: string,"shipper"?: string | null,"signed_doc_id"?: string | null,"status"?: string,"terminal"?: string | null,"transport_job_id"?: string | null,"transporter"?: string | null,"truck_no"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"vessel"?: string | null,"waybill_no"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "waybills_container_id_fkey"
      columns: ["container_id"]
isOneToOne: false
      referencedRelation: "container_status"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "waybills_container_id_fkey"
      columns: ["container_id"]
isOneToOne: false
      referencedRelation: "containers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "waybills_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "waybills_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "waybills_signed_doc_id_fkey"
      columns: ["signed_doc_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "waybills_transport_job_id_fkey"
      columns: ["transport_job_id"]
isOneToOne: false
      referencedRelation: "transport_jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "waybills_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"work_steps": {
                  Row: {
                    "action": string,"archived": boolean,"created_at": string,"created_by": string | null,"date_column": string,"done_by": string,"due_hours": number,"id": string,"key": string,"label": string,"moves_to": Database["public"]['Enums']["shipment_status"] | null,"optional": boolean,"position": number,"services": (Database["public"]['Enums']["service_type"])[],"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"date_column": string,"done_by": string,"due_hours": number,"id"?: string,"key": string,"label": string,"moves_to"?: Database["public"]['Enums']["shipment_status"] | null,"optional"?: boolean,"position": number,"services": (Database["public"]['Enums']["service_type"])[],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "action"?: string,"archived"?: boolean,"created_at"?: string,"created_by"?: string | null,"date_column"?: string,"done_by"?: string,"due_hours"?: number,"id"?: string,"key"?: string,"label"?: string,"moves_to"?: Database["public"]['Enums']["shipment_status"] | null,"optional"?: boolean,"position"?: number,"services"?: (Database["public"]['Enums']["service_type"])[],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "work_steps_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_steps_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "container_status": {
                  Row: {
                    "archived": boolean,"container_no": string,"created_at": string,"created_by": string | null,"demurrage_cost": number | null,"demurrage_days": number | null,"demurrage_days_to_date": number | null,"detention_cost": number | null,"detention_days": number | null,"detention_days_to_date": number | null,"discharge_date": string | null,"empty_return_due": string | null,"empty_returned_at": string | null,"file_ref": string | null,"free_days": number | null,"free_days_left": number | null,"free_time_end": string | null,"gated_out_at": string | null,"id": string,"released_at": string | null,"seal_no": string | null,"shipment_id": string,"size_type": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "containers_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "containers_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "containers_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"open_shipments_overview": {
                  Row: {
                    "actual_cost": number | null,"assigned_officer_id": string | null,"assigned_officer_name": string | null,"ata": string | null,"bl_or_awb_no": string | null,"containers": number | null,"containers_in_port": number | null,"created_at": string | null,"critical_payment_requests": number | null,"currency": string | null,"customer_id": string | null,"customer_name": string | null,"declaration_no": string | null,"delay_reason": string | null,"desk_lead_id": string | null,"desk_lead_name": string | null,"earliest_free_time_end": string | null,"earliest_payment_deadline": string | null,"estimated_cost": number | null,"eta": string | null,"file_ref": string | null,"free_days_left": number | null,"free_time_rag": string | null,"id": string | null,"invoiced_amount": number | null,"margin": number | null,"mode": Database["public"]['Enums']["transport_mode"] | null,"next_action": string | null,"next_action_due": string | null,"next_action_overdue": boolean | null,"next_action_owner_id": string | null,"next_action_owner_name": string | null,"open_payment_amounts": Json | null,"open_payment_requests": number | null,"payment_rag": string | null,"payment_requests": Json | null,"quoted_amount": number | null,"risk_rating": Database["public"]['Enums']["risk_rating"] | null,"service_type": Database["public"]['Enums']["service_type"] | null,"stage": number | null,"status": Database["public"]['Enums']["shipment_status"] | null,"updated_at": string | null,"vessel_or_flight": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"shipment_facts": {
                  Row: {
                    "assigned_officer_id": string | null,"assigned_officer_name": string | null,"ata": string | null,"bl_or_awb_no": string | null,"blocked_at": string | null,"blocked_reason": string | null,"boe_assessed_on": string | null,"boe_status": string | null,"boe_submitted_on": string | null,"cargo_description": string | null,"cleared_on": string | null,"closed_at": string | null,"container_nos": (string)[] | null,"container_spec": string | null,"containers": number | null,"containers_in_port": number | null,"cost": number | null,"created_at": string | null,"currency": string | null,"customer_id": string | null,"customer_name": string | null,"declaration_no": string | null,"delay_cargo": string | null,"delay_clearance": string | null,"delay_customs": string | null,"delay_line": string | null,"delay_money": string | null,"delay_permits": string | null,"delay_reason": string | null,"delay_terminal": string | null,"delivered_at": string | null,"desk_lead_id": string | null,"do_requested_on": string | null,"duty_paid_on": string | null,"earliest_free_time_end": string | null,"earliest_payment_deadline": string | null,"eta": string | null,"etd": string | null,"exemption_applied_on": string | null,"exemption_approved_on": string | null,"exemption_status": string | null,"file_ref": string | null,"free_days": number | null,"fx_rate": number | null,"id": string | null,"invoice_sent_on": string | null,"invoiced_at": string | null,"last_activity_at": string | null,"line_paid_on": string | null,"line_requested_on": string | null,"margin": number | null,"missing_documents": number | null,"mode": Database["public"]['Enums']["transport_mode"] | null,"next_action": string | null,"next_action_due": string | null,"next_action_owner_id": string | null,"next_action_owner_name": string | null,"next_step": string | null,"open_payments": number | null,"opened_on": string | null,"operation_date": string | null,"payments_to_approve": number | null,"permit_agencies": string | null,"permit_status": string | null,"permits": Json | null,"permits_applied_on": string | null,"permits_approved_on": string | null,"port_of_discharge": string | null,"port_of_loading": string | null,"pre_alert_on": string | null,"regime": string | null,"register_no": string | null,"revenue": number | null,"risk_rating": Database["public"]['Enums']["risk_rating"] | null,"service_type": Database["public"]['Enums']["service_type"] | null,"shipper": string | null,"shipping_line_or_airline": string | null,"stage": number | null,"status": Database["public"]['Enums']["shipment_status"] | null,"terminal_paid_on": string | null,"terminal_requested_on": string | null,"teu": number | null,"truck_delay_days": number | null,"trucks_received_on": string | null,"trucks_requested_on": string | null,"vessel_or_flight": string | null,"voyage": string | null,"waiting_on": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"warehouse_stock": {
                  Row: {
                    "customer_id": string,"customer_name": string | null,"item": string | null,"item_key": string | null,"last_moved_at": string | null,"locations": string | null,"quantity": number | null,"unit": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "warehouse_movements_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "advance_shipment":
{ Args: { "p_evidence_file_id"?: string,"p_note"?: string,"p_shipment_id": string,"p_status": Database["public"]['Enums']["shipment_status"] }; Returns: string
                           },
"can_see_commercial":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"can_see_monthly":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"can_see_paper":
{ Args: { "p_by": string,"p_id": string,"p_type": string }; Returns: boolean
                           },
"can_see_prices":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"can_work":
{ Args: { "p_area": string }; Returns: boolean
                           },
"can_write":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"current_profile_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"current_role_name":
{ Args: Record<PropertyKey, never>; Returns: Database["public"]['Enums']["user_role"]
                           },
"decide_limit":
{ Args: { "p_approve": boolean,"p_id": string,"p_reason"?: string }; Returns: string
                           },
"field_customers":
{ Args: { "p_id"?: string }; Returns: {
              "address": string | null,
"aliases": (string)[],
"archived": boolean,
"contact_person": string | null,
"created_at": string,
"created_by": string | null,
"credit_agreed_days": number,
"credit_terms_days": number,
"disbursement_pct": number | null,
"email": string | null,
"free_days": number | null,
"id": string,
"name": string,
"notes": string | null,
"phone": string | null,
"prepayment_required": boolean,
"rate_card": NonNullable<Json>,
"risk_rating": Database["public"]['Enums']["risk_rating"],
"tin": string | null,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "customers"
        isOneToOne: true
        isSetofReturn: true
      } },
"field_files":
{ Args: { "p_id"?: string }; Returns: {
              "actual_cost": number | null,
"archived": boolean,
"assigned_officer_id": string | null,
"ata": string | null,
"bl_or_awb_no": string | null,
"blocked_at": string | null,
"blocked_reason": string | null,
"boe_assessed_on": string | null,
"boe_status": string | null,
"boe_submitted_on": string | null,
"cargo_description": string | null,
"cif_value": number | null,
"cleared_on": string | null,
"closed_at": string | null,
"container_spec": string | null,
"created_at": string,
"created_by": string | null,
"currency": string,
"customer_id": string,
"declaration_no": string | null,
"delay_cargo": string | null,
"delay_clearance": string | null,
"delay_customs": string | null,
"delay_line": string | null,
"delay_money": string | null,
"delay_permits": string | null,
"delay_reason": string | null,
"delay_terminal": string | null,
"delivered_at": string | null,
"desk_lead_id": string | null,
"disbursement_fee": number | null,
"do_no": string | null,
"do_requested_on": string | null,
"do_valid_until": string | null,
"duty_paid_on": string | null,
"estimated_cost": number | null,
"eta": string | null,
"etd": string | null,
"exemption_applied_on": string | null,
"exemption_approved_on": string | null,
"exemption_status": string | null,
"fee_lines": Json | null,
"file_ref": string,
"free_days": number | null,
"fx_rate": number,
"hs_codes": (string)[],
"icums_checked_at": string | null,
"icums_status": string | null,
"id": string,
"invoice_sent_on": string | null,
"invoiced_amount": number | null,
"invoiced_at": string | null,
"last_activity_at": string,
"line_paid_on": string | null,
"line_requested_on": string | null,
"margin": number | null,
"mode": Database["public"]['Enums']["transport_mode"] | null,
"next_action": string | null,
"next_action_auto": boolean,
"next_action_due": string | null,
"next_action_owner_id": string | null,
"next_step": string | null,
"opened_on": string | null,
"operation_date": string | null,
"packages": number | null,
"permit_agencies": string | null,
"permit_status": string | null,
"permits": Json | null,
"permits_applied_on": string | null,
"permits_approved_on": string | null,
"port_of_discharge": string | null,
"port_of_loading": string | null,
"pre_alert_on": string | null,
"price_manual": boolean,
"quote_by": string | null,
"quoted_amount": number | null,
"regime": string | null,
"register_no": string | null,
"register_remarks": string | null,
"register_status": string | null,
"service_type": Database["public"]['Enums']["service_type"],
"shipper": string | null,
"shipping_line_or_airline": string | null,
"status": Database["public"]['Enums']["shipment_status"],
"status_evidence_id": string | null,
"status_note": string | null,
"terminal_paid_on": string | null,
"terminal_requested_on": string | null,
"teu": number | null,
"truck_delay_days": number | null,
"trucks_received_on": string | null,
"trucks_requested_on": string | null,
"ucl_cleared_on": string | null,
"ucl_on": string | null,
"updated_at": string,
"updated_by": string | null,
"vessel_or_flight": string | null,
"voyage": string | null,
"waiting_on": string | null,
"weight_kg": number | null
            }
                          SetofOptions: {
        from: "*"
        to: "shipments"
        isOneToOne: true
        isSetofReturn: true
      } },
"field_truck_step":
{ Args: { "p_at"?: string,"p_id": string,"p_pod_doc_id"?: string,"p_status": Database["public"]['Enums']["transport_status"] }; Returns: undefined
                           },
"field_trucks":
{ Args: { "p_shipment_id"?: string }; Returns: {
              "archived": boolean,
"container_id": string | null,
"created_at": string,
"created_by": string | null,
"delivered_at": string | null,
"delivery_address": string | null,
"driver_name": string | null,
"driver_phone": string | null,
"id": string,
"pickup_at": string | null,
"pod_doc_id": string | null,
"rate": number | null,
"shipment_id": string,
"status": Database["public"]['Enums']["transport_status"],
"transporter": string,
"truck_no": string | null,
"updated_at": string,
"updated_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "transport_jobs"
        isOneToOne: false
        isSetofReturn: true
      } },
"intake_save":
{ Args: { "p": Json }; Returns: Json
                           },
"is_active_user":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_manager":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_managing_director":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"sign_in_step":
{ Args: never; Returns: string },
"sign_in_codes":
{ Args: never; Returns: string[] },
"reset_sign_in_code":
{ Args: { "p_profile_id": string }; Returns: undefined },
"log_password_reset":
{ Args: { "p_profile_id": string }; Returns: undefined
                           },
"refill_waybill":
{ Args: { "p_id": string }; Returns: undefined
                           },
"refresh_overdue":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"reprice_customer":
{ Args: { "p_customer_id": string }; Returns: number
                           },
"setting":
{ Args: { "p_default"?: Json,"p_key": string }; Returns: Json
                           },
"status_stage":
{ Args: { "s": Database["public"]['Enums']["shipment_status"] }; Returns: number
                           }
          }
          Enums: {
            "action_source": "Huddle"|"Weekly review"|"Management review"|"Exception","action_status": "Open"|"In progress"|"Done"|"Cancelled","audit_action": "insert"|"update"|"archive"|"restore"|"delete","cash_advance_status": "Requested"|"Issued"|"Retired"|"Overdue","cost_category": "Duty"|"Port charges"|"Terminal"|"Shipping line"|"Transport"|"Warehouse"|"Demurrage"|"EPA fee"|"GSA fee"|"COC"|"Phyto fee"|"Detention"|"UCL"|"State warehouse rent"|"Other","desk": "Import"|"Export & Transport"|"Warehouse"|"Support"|"Management"|"Finance","document_status": "Missing"|"Received"|"Verified"|"Rejected","document_type": "Bill of Lading"|"AWB"|"Commercial Invoice"|"Packing List"|"Permit"|"Exemption"|"Declaration"|"Assessment"|"Release"|"Delivery Order"|"Waybill"|"POD"|"Receipt"|"Other","exception_type": "Delay"|"Demurrage risk"|"Cargo discrepancy"|"Customer complaint"|"Payment delay"|"Integrity concern"|"Safety"|"Other","invoice_status": "Draft"|"Issued"|"Part-paid"|"Paid"|"Overdue","movement_type": "Receipt"|"Dispatch"|"Adjustment","payee_type": "Customs"|"GPHA"|"Terminal"|"Shipping Line"|"Transporter"|"Other","payment_status": "Draft"|"Submitted"|"Approved"|"Rejected"|"Paid"|"Receipted","priority": "Critical"|"High"|"Routine","risk_rating": "Low"|"Medium"|"High","root_cause": "Customer"|"Documentation"|"Payment"|"Customs"|"Shipping line"|"Terminal"|"Transport"|"Internal"|"Other","service_type": "Import"|"Export"|"Transport"|"Warehouse","shipment_status": "New"|"Documents Pending"|"Documentation in Progress"|"Assessment Completed"|"Payment Pending"|"Clearance in Progress"|"Release Pending"|"Released"|"Transport Arranged"|"In Transit"|"Delivered"|"Invoicing Pending"|"Invoiced"|"Closed","transport_mode": "Sea"|"Air"|"Road","transport_status": "Planned"|"Dispatched"|"In transit"|"Delivered"|"Cancelled","user_role": "Admin"|"Managing Director"|"Operations Manager"|"Desk Lead"|"Support Team Leader"|"Officer"|"Documentation Officer"|"Customer Service Officer"|"Field Clerk"|"Invoicing Officer"|"Finance"|"Viewer"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "action_source": ["Huddle", "Weekly review", "Management review", "Exception"],"action_status": ["Open", "In progress", "Done", "Cancelled"],"audit_action": ["insert", "update", "archive", "restore", "delete"],"cash_advance_status": ["Requested", "Issued", "Retired", "Overdue"],"cost_category": ["Duty", "Port charges", "Terminal", "Shipping line", "Transport", "Warehouse", "Demurrage", "EPA fee", "GSA fee", "COC", "Phyto fee", "Detention", "UCL", "State warehouse rent", "Other"],"desk": ["Import", "Export & Transport", "Warehouse", "Support", "Management", "Finance"],"document_status": ["Missing", "Received", "Verified", "Rejected"],"document_type": ["Bill of Lading", "AWB", "Commercial Invoice", "Packing List", "Permit", "Exemption", "Declaration", "Assessment", "Release", "Delivery Order", "Waybill", "POD", "Receipt", "Other"],"exception_type": ["Delay", "Demurrage risk", "Cargo discrepancy", "Customer complaint", "Payment delay", "Integrity concern", "Safety", "Other"],"invoice_status": ["Draft", "Issued", "Part-paid", "Paid", "Overdue"],"movement_type": ["Receipt", "Dispatch", "Adjustment"],"payee_type": ["Customs", "GPHA", "Terminal", "Shipping Line", "Transporter", "Other"],"payment_status": ["Draft", "Submitted", "Approved", "Rejected", "Paid", "Receipted"],"priority": ["Critical", "High", "Routine"],"risk_rating": ["Low", "Medium", "High"],"root_cause": ["Customer", "Documentation", "Payment", "Customs", "Shipping line", "Terminal", "Transport", "Internal", "Other"],"service_type": ["Import", "Export", "Transport", "Warehouse"],"shipment_status": ["New", "Documents Pending", "Documentation in Progress", "Assessment Completed", "Payment Pending", "Clearance in Progress", "Release Pending", "Released", "Transport Arranged", "In Transit", "Delivered", "Invoicing Pending", "Invoiced", "Closed"],"transport_mode": ["Sea", "Air", "Road"],"transport_status": ["Planned", "Dispatched", "In transit", "Delivered", "Cancelled"],"user_role": ["Admin", "Managing Director", "Operations Manager", "Desk Lead", "Support Team Leader", "Officer", "Documentation Officer", "Customer Service Officer", "Field Clerk", "Invoicing Officer", "Finance", "Viewer"]
          }
        }
} as const
