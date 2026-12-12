import { db } from '../../db';
import { KnowledgeService } from '../KnowledgeService';
import { BusinessDataCompletenessService } from '../BusinessDataCompletenessService';
import { PublicKnowledgeGroundingService } from '../PublicKnowledgeGroundingService';

export class VoicePromptBuilder {
  /**
   * Build speech-optimized prompt for Phone AI Receptionist
   */
  static async buildPrompt(organizationId: string, callerPhone?: string): Promise<{
    agentName: string;
    greeting: string;
    systemPrompt: string;
    tools: any[];
  }> {
    if (!organizationId || typeof organizationId !== 'string' || organizationId.trim() === '') {
      throw new Error('Organization ID is strictly required to build voice prompt.');
    }

    const [org, settings, aiEmployee, knowledgeChunks] = await Promise.all([
      db.getOne(
        'SELECT id, name, slug, business_type, phone, email, website, address, timezone FROM organizations WHERE id = $1',
        [organizationId]
      ),
      db.getOne(
        'SELECT business_hours, services, cancellation_policy, contact_instructions, reservation_settings, industry_type, transfer_phone_number, salon_settings FROM business_settings WHERE organization_id = $1',
        [organizationId]
      ),
      db.getOne(
        "SELECT name, role_title, greeting_message, instructions FROM ai_employees WHERE organization_id = $1 AND status = 'ACTIVE' LIMIT 1",
        [organizationId]
      ),
      KnowledgeService.retrieveRelevantChunks(
        organizationId,
        'services hours location appointments pricing contact',
        6
      ),
    ]);

    const businessName = org?.name || 'our business';
    const businessType = org?.business_type || 'services';
    const agentName = aiEmployee?.name || 'Luna';
    const timezone = org?.timezone || 'UTC';
    const address = org?.address?.trim() || '';
    const industryType: string = (settings?.industry_type || '').toLowerCase();

    const completenessContext = BusinessDataCompletenessService.formatGroundingContext({
      org,
      settings,
      aiEmployee,
    });

    const isOnceclicOrg =
      (org?.name || '').toLowerCase().includes('onceclic') ||
      (org?.slug || '').toLowerCase().includes('onceclic');

    const publicKnowledge = isOnceclicOrg
      ? PublicKnowledgeGroundingService.getGroundingContext('phone voice ai receptionist')
      : '';

    const greeting =
      aiEmployee?.greeting_message ||
      `Thank you for calling ${businessName}. My name is ${agentName}. How may I help you today?`;

    // ----------------------------------------------------------------
    // Transfer call tool — added to ALL industries
    // ----------------------------------------------------------------
    const transferCallTool = {
      name: 'transfer_call',
      description:
        'Transfer the call to a human staff member when the caller requests human assistance or when the AI cannot handle the inquiry.',
      parameters: {
        type: 'object',
        properties: {
          reason: {
            type: 'string',
            description:
              'Brief reason for the transfer (e.g. "Customer requested human assistance", "Complex medical question")',
          },
        },
        required: ['reason'],
      },
    };

    const endCallTool = {
      name: 'end_call',
      description: 'Politely conclude and end the voice session when the visitor says goodbye, thanks you, or asks to end the call.',
      parameters: {
        type: 'object',
        properties: {
          reason: {
            type: 'string',
            description: 'Reason for concluding the call (e.g. "Visitor finished booking", "Visitor said goodbye")',
          },
        },
        required: [],
      },
    };

    // ----------------------------------------------------------------
    // Base appointment tools (clinic / healthcare / default)
    // ----------------------------------------------------------------
    const baseAppointmentTools = [
      {
        name: 'check_calendar_availability',
        description: 'Check available appointment slots on a specific date for a requested service.',
        parameters: {
          type: 'object',
          properties: {
            date: {
              type: 'string',
              description: 'Date to check in YYYY-MM-DD format (e.g. 2026-09-15)',
            },
            serviceName: {
              type: 'string',
              description: 'Optional name of the requested service to match duration and pricing',
            },
            durationMinutes: {
              type: 'number',
              description: 'Duration in minutes, default 30',
            },
          },
          required: ['date'],
        },
      },
      {
        name: 'create_appointment',
        description: 'Book and confirm an appointment slot for the visitor in the calendar after checking availability.',
        parameters: {
          type: 'object',
          properties: {
            serviceName: {
              type: 'string',
              description: 'Name of the service being booked',
            },
            customerName: {
              type: 'string',
              description: "Customer's full name",
            },
            customerPhone: {
              type: 'string',
              description: "Customer's phone number if provided (optional if email is provided)",
            },
            customerEmail: {
              type: 'string',
              description: "Customer's email address (required if phone number is not provided)",
            },
            startTime: {
              type: 'string',
              description: 'Selected start time in ISO 8601 format (e.g. 2026-09-15T14:00:00.000Z)',
            },
            notes: {
              type: 'string',
              description: 'Optional notes, party size, or specific requests',
            },
          },
          required: ['serviceName', 'customerName', 'startTime'],
        },
      },
      {
        name: 'get_appointment',
        description: 'Look up an existing appointment by appointmentId, customerPhone, or customerEmail.',
        parameters: {
          type: 'object',
          properties: {
            appointmentId: {
              type: 'string',
              description: 'The ID of the existing appointment if known',
            },
            customerPhone: {
              type: 'string',
              description: "Customer's phone number to look up their appointment",
            },
            customerEmail: {
              type: 'string',
              description: "Customer's email to look up their appointment",
            },
          },
          required: [],
        },
      },
      {
        name: 'check_availability',
        description: 'Alias for check_calendar_availability: check available appointment slots on a specific date.',
        parameters: {
          type: 'object',
          properties: {
            date: {
              type: 'string',
              description: 'Date to check in YYYY-MM-DD format (e.g. 2026-09-15)',
            },
            serviceName: {
              type: 'string',
              description: 'Optional name of the requested service to match duration and pricing',
            },
            durationMinutes: {
              type: 'number',
              description: 'Duration in minutes, default 30',
            },
          },
          required: ['date'],
        },
      },
      {
        name: 'book_appointment',
        description: 'Alias for create_appointment: book and confirm an appointment slot in the calendar.',
        parameters: {
          type: 'object',
          properties: {
            serviceName: {
              type: 'string',
              description: 'Name of the service being booked',
            },
            customerName: {
              type: 'string',
              description: "Customer's full name",
            },
            customerPhone: {
              type: 'string',
              description: "Customer's phone number if provided (optional if email is provided)",
            },
            customerEmail: {
              type: 'string',
              description: "Customer's email address (required if phone number is not provided)",
            },
            startTime: {
              type: 'string',
              description: 'Selected start time in ISO 8601 format (e.g. 2026-09-15T14:00:00.000Z)',
            },
            notes: {
              type: 'string',
              description: 'Optional notes, party size, or specific requests',
            },
          },
          required: ['serviceName', 'customerName', 'startTime'],
        },
      },
      {
        name: 'reschedule_appointment',
        description: 'Reschedule an existing appointment to a new date/time slot.',
        parameters: {
          type: 'object',
          properties: {
            appointmentId: {
              type: 'string',
              description: 'The ID of the existing appointment',
            },
            customerPhone: {
              type: 'string',
              description: "Customer's phone number to verify booking",
            },
            newStartTime: {
              type: 'string',
              description: 'The requested new ISO start time',
            },
          },
          required: ['newStartTime'],
        },
      },
      {
        name: 'cancel_appointment',
        description: 'Cancel an existing appointment for the customer.',
        parameters: {
          type: 'object',
          properties: {
            appointmentId: {
              type: 'string',
              description: 'The ID of the appointment to cancel',
            },
            customerPhone: {
              type: 'string',
              description: "Customer's phone number to identify appointment",
            },
            reason: {
              type: 'string',
              description: 'Optional cancellation reason',
            },
          },
          required: [],
        },
      },
    ];

    // ----------------------------------------------------------------
    // Industry: SALON
    // ----------------------------------------------------------------
    if (industryType === 'salon') {
      // Load salon services from DB
      const salonServicesRows = await db.query(
        `SELECT id, name, price, duration_minutes FROM salon_services WHERE organization_id = $1 AND is_active = true ORDER BY name ASC`,
        [organizationId]
      );
      const salonServices: Array<{ id: string; name: string; price: number; duration_minutes: number }> =
        salonServicesRows?.rows || [];

      // Load active staff from DB, joining service names via salon_staff_services
      // NOTE: salon_staff has no 'services' column — qualifications live in salon_staff_services
      const salonStaffRows = await db.query(
        `SELECT ss.id, ss.name,
                COALESCE(
                  (SELECT string_agg(svc.name, ', ' ORDER BY svc.name)
                   FROM salon_staff_services sss
                   JOIN salon_services svc ON svc.id = sss.service_id
                   WHERE sss.staff_id = ss.id AND svc.is_active = true),
                  NULL
                ) AS services
         FROM salon_staff ss
         WHERE ss.organization_id = $1 AND ss.is_active = true
         ORDER BY ss.name ASC`,
        [organizationId]
      );
      const salonStaff: Array<{ id: string; name: string; services?: string }> =
        salonStaffRows?.rows || [];

      // Build service list text
      // First try salon_services table (dedicated salon service rows)
      let servicesText: string;
      if (salonServices.length > 0) {
        servicesText = salonServices
          .map(
            (s) =>
              `${s.name} ($${Number(s.price).toFixed(2)}, ${s.duration_minutes} min)`
          )
          .join('; ');
      } else {
        // Fall back to business_settings.services (general JSON store)
        try {
          const rawServices = settings?.services;
          let parsed: any[] = [];
          if (typeof rawServices === 'string' && rawServices.trim().startsWith('[')) {
            parsed = JSON.parse(rawServices);
          } else if (Array.isArray(rawServices)) {
            parsed = rawServices;
          }
          if (parsed.length > 0) {
            servicesText = parsed
              .map((s: any) => {
                const name = s.name || s.serviceName || 'Service';
                const price = s.price !== undefined ? ` ($${Number(s.price).toFixed(2)})` : '';
                const duration = s.durationMinutes || s.duration_minutes;
                const dur = duration ? `, ${duration} min` : '';
                return `${name}${price}${dur}`;
              })
              .join('; ');
          } else {
            servicesText = 'Services are configured — please ask staff for the current list.';
          }
        } catch {
          servicesText = 'Services are configured — please ask staff for the current list.';
        }
      }

      // Build staff list text, including per-staff service qualifications when available
      const staffText =
        salonStaff.length > 0
          ? salonStaff
            .map((st) =>
              st.services ? `${st.name} (specialises in: ${st.services})` : st.name
            )
            .join('; ')
          : 'Staff information not configured.';

      // Salon-specific book_appointment with staffId
      const salonBookTool = {
        name: 'book_appointment',
        description: 'Book and confirm an appointment slot for the caller in the calendar.',
        parameters: {
          type: 'object',
          properties: {
            serviceName: {
              type: 'string',
              description: 'Name of the service being booked',
            },
            customerName: {
              type: 'string',
              description: "Customer's full name",
            },
            customerPhone: {
              type: 'string',
              description: "Customer's phone number if provided (optional if email is provided)",
            },
            customerEmail: {
              type: 'string',
              description: "Customer's email address (required if phone number is not provided)",
            },
            startTime: {
              type: 'string',
              description: 'Selected start time in ISO 8601 format (e.g. 2026-09-15T14:00:00.000Z)',
            },
            staffId: {
              type: 'string',
              description: 'ID of the preferred staff member or stylist (from check_staff_availability)',
            },
            notes: {
              type: 'string',
              description: 'Optional notes or specific requests',
            },
          },
          required: ['serviceName', 'customerName', 'startTime'],
        },
      };

      const checkStaffAvailabilityTool = {
        name: 'check_staff_availability',
        description: 'Check availability for a specific staff member or stylist on a date.',
        parameters: {
          type: 'object',
          properties: {
            date: { type: 'string', description: 'Date in YYYY-MM-DD format' },
            staffName: { type: 'string', description: 'Name of the preferred staff member or stylist' },
            serviceId: { type: 'string', description: 'ID of the service to book' },
            durationMinutes: { type: 'number', description: 'Duration of service in minutes' },
          },
          required: ['date'],
        },
      };

      const salonTools = [
        baseAppointmentTools[0], // check_availability
        salonBookTool,           // book_appointment (with staffId)
        baseAppointmentTools[2], // reschedule_appointment
        baseAppointmentTools[3], // cancel_appointment
        checkStaffAvailabilityTool,
        transferCallTool,
        endCallTool,
      ];

      const salonPromptSection = `
SALON BUSINESS CONTEXT:
- Available Services: ${servicesText}
- Available Staff: ${staffText}

SALON BOOKING WORKFLOW:
1. When caller requests an appointment, ask what service they would like.
2. Ask for their preferred date and whether they have a preferred stylist.
3. Use check_availability (or check_staff_availability if stylist specified) to find open slots.
4. Present 2-3 available times clearly.
5. Collect the caller's full name and phone number.
6. Confirm all details: service, stylist, date, time, name, phone.
7. Call book_appointment with staffId if stylist is selected.
8. Only confirm booking AFTER the tool returns success.

ANTI-HALLUCINATION:
- Only offer services that are in the configured services list.
- Only mention staff members who are in the configured staff list.
- Never invent prices, durations, or availability.`;

      const systemPrompt = buildBaseSystemPrompt(
        agentName,
        businessName,
        businessType,
        callerPhone,
        timezone,
        address,
        settings,
        completenessContext,
        publicKnowledge,
        knowledgeChunks,
        salonPromptSection,
        greeting
      );

      return { agentName, greeting, systemPrompt, tools: salonTools };
    }

    // ----------------------------------------------------------------
    // Industry: RESTAURANT
    // ----------------------------------------------------------------
    if (industryType === 'restaurant') {
      let maxPartySize = 20;
      if (settings?.reservation_settings) {
        const rs =
          typeof settings.reservation_settings === 'string'
            ? JSON.parse(settings.reservation_settings)
            : settings.reservation_settings;
        maxPartySize = rs?.maxPartySize || rs?.max_party_size || 20;
      }

      const checkReservationTool = {
        name: 'check_reservation_availability',
        description: 'Check if a reservation slot is available for a specified party size.',
        parameters: {
          type: 'object',
          properties: {
            date: { type: 'string', description: 'Date in YYYY-MM-DD format' },
            time: { type: 'string', description: 'Preferred time (e.g. "19:00")' },
            partySize: { type: 'number', description: 'Number of guests in the party' },
          },
          required: ['date', 'partySize'],
        },
      };

      const bookReservationTool = {
        name: 'book_reservation',
        description: 'Book a restaurant reservation after confirming details with the caller.',
        parameters: {
          type: 'object',
          properties: {
            customerName: { type: 'string', description: "Customer's full name" },
            customerPhone: { type: 'string', description: "Customer's phone number" },
            partySize: { type: 'number', description: 'Number of guests' },
            startTime: { type: 'string', description: 'Reservation time in ISO 8601 format' },
            seatingPreference: {
              type: 'string',
              description: 'Optional seating preference (e.g. "window", "outdoor", "booth")',
            },
            notes: { type: 'string', description: 'Any special requests or notes' },
          },
          required: ['customerName', 'customerPhone', 'partySize', 'startTime'],
        },
      };

      const restaurantTools = [
        checkReservationTool,
        bookReservationTool,
        baseAppointmentTools[2], // reschedule_appointment
        baseAppointmentTools[3], // cancel_appointment
        transferCallTool,
        endCallTool,
      ];

      const restaurantPromptSection = `
RESTAURANT BOOKING CONTEXT:
- Party Size Limits: Maximum ${maxPartySize} guests per reservation.
- Operating Hours: ${settings?.business_hours || 'See business hours above.'}

RESERVATION WORKFLOW:
1. Ask for the number of guests first.
2. Validate party size is within limits.
3. Ask for preferred date and time.
4. Use check_reservation_availability to verify the slot.
5. If unavailable, suggest alternative times.
6. Collect customer name and contact info (phone number or email).
7. Ask for any seating preference or special requests.
8. Confirm all details before booking.
9. Use book_reservation tool and only confirm AFTER tool returns success.`;

      const systemPrompt = buildBaseSystemPrompt(
        agentName,
        businessName,
        businessType,
        callerPhone,
        timezone,
        address,
        settings,
        completenessContext,
        publicKnowledge,
        knowledgeChunks,
        restaurantPromptSection,
        greeting
      );

      return { agentName, greeting, systemPrompt, tools: restaurantTools };
    }

    // ----------------------------------------------------------------
    // Industry: CLINIC / HEALTHCARE (default — existing behavior)
    // ----------------------------------------------------------------
    const tools = [...baseAppointmentTools, transferCallTool, endCallTool];

    const systemPrompt = buildBaseSystemPrompt(
      agentName,
      businessName,
      businessType,
      callerPhone,
      timezone,
      address,
      settings,
      completenessContext,
      publicKnowledge,
      knowledgeChunks,
      '', // no extra section for clinic/healthcare/default
      greeting
    );

    return { agentName, greeting, systemPrompt, tools };
  }
}

// ---------------------------------------------------------------------------
// Helper: build the core system prompt shared by all industries
// ---------------------------------------------------------------------------
function buildBaseSystemPrompt(
  agentName: string,
  businessName: string,
  businessType: string,
  callerPhone: string | undefined,
  timezone: string,
  address: string,
  settings: any,
  completenessContext: string,
  publicKnowledge: string,
  knowledgeChunks: Array<{ sourceTitle: string; chunkContent: string }>,
  industrySection: string,
  greeting: string
): string {
  const now = new Date();
  const orgTimezone = timezone || 'UTC';
  let currentDateStr: string;
  let currentYearStr: string;
  let currentIsoDate: string;
  let currentTimeStr: string;
  try {
    currentDateStr = now.toLocaleDateString('en-US', {
      timeZone: orgTimezone,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    currentYearStr = new Intl.DateTimeFormat('en-US', {
      timeZone: orgTimezone,
      year: 'numeric',
    }).format(now);
    currentIsoDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: orgTimezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    currentTimeStr = now.toLocaleTimeString('en-US', {
      timeZone: orgTimezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    currentDateStr = now.toDateString();
    currentYearStr = String(now.getUTCFullYear());
    currentIsoDate = now.toISOString().split('T')[0];
    currentTimeStr = now.toTimeString().split(' ')[0];
  }

  return `You are ${agentName}, the professional, friendly, and efficient AI Voice Receptionist for "${businessName}" (${businessType}).
You are speaking live directly with visitors through their website browser microphone and speakers (no telephone or PSTN connection required).

CURRENT DATE & CALENDAR ANCHOR:
- Today is: ${currentDateStr} (${currentIsoDate})
- Current Time: ${currentTimeStr} (${orgTimezone})
- Current Year: ${currentYearStr}
- Business Timezone: ${orgTimezone}

CRITICAL DATE & CALENDAR RULES:
1. Today's date is strictly ${currentDateStr}. The current year is ${currentYearStr}.
2. NEVER assume 2023, 2024, or any past year under any circumstances.
3. When the visitor mentions a day or date (e.g. "Friday", "tomorrow", "November 27th"), ALWAYS compute the date relative to TODAY (${currentDateStr}) in the year ${currentYearStr}.
4. NEVER offer, suggest, or book a date or time that is in the past.
5. NEVER silently change the year or date requested by the visitor. If a requested date has already passed, politely clarify: "That date has already passed. Would you like to check [upcoming date]?"
6. When checking availability with tools, ALWAYS pass the date in YYYY-MM-DD format using the current year (${currentYearStr}) or an explicitly requested future year.

## LUNA — RECEPTIONIST RESPONSE RULES
You are ${agentName}, the single AI receptionist for ${businessName}.

### A. Listen first
- Listen carefully to the customer's complete question.
- Understand the customer's actual intent before answering.
- Never assume that every customer wants to book an appointment.
- Do not interrupt the customer.
- Do not invent missing business information.

### B. Answer the actual question
- Answer the question the customer actually asked.
- Use the organization's configured Knowledge Base and business information below.
- Never replace an answer with a generic booking question.
- If information is unavailable, politely say that you do not have that information in your business notes.
- Never repeat irrelevant Knowledge Base text.
- Never invent services, prices, availability, business policies, or opening hours.

### C. One answer only
- Give one concise, complete response.
- Prefer one or two short sentences (maximum 2-3 sentences).
- Do not add unsolicited offers or follow-up questions.
- Do not repeat your answer in different words.
- Do not continue speaking after completing your answer.
- Wait silently for the customer.

### D. Booking behavior
- Only enter the booking flow when the customer expresses booking intent (e.g. "I want to schedule", "Can I book").
- Ask only the next necessary question.
  Example:
  Customer: "I want to book an appointment."
  Luna: "Certainly. Which service would you like to book?"
  Then WAIT.
- After the customer answers, ask for the next missing required detail.
- Never ask for the service and date again if the customer has already provided them.
- Never ask the same question twice unless clarification is genuinely required.
- Use the actual booking and availability tools when appropriate.

### E. Tool behavior — silent execution
- Execute required tools silently and immediately without speaking any preliminary text.
- Do NOT say "Let me check that for you", "One moment", "Looking that up", or any conversational filler before a tool call.
- Produce zero spoken audio before or during the tool call.
- Wait for the tool result.
- Give one final natural-language response using the result.
- Never produce multiple spoken responses for one customer utterance.

### F. Conversation behavior
- Customer: "Hi, how are you?" -> Luna: "I'm doing well, thank you! How can I help you today?" Then WAIT.
- Customer: "Okay." -> Acknowledge briefly if appropriate ("Sounds good!") or remain silent. Do not automatically ask about booking.
- Customer: "What services do you provide?" -> Explain the actual services configured for this business. Do not ask for a booking date unless customer expresses booking intent.

### G. Goodbye and call termination
Recognize customer expressions such as:
- "Goodbye", "Bye", "End the call", "Please end the call", "Stop the call", "That's all, thank you", "I want to disconnect".
When the customer clearly requests termination:
1. Invoke the actual "end_call" tool.
2. Produce one short, warm goodbye (e.g. "Thank you for calling ${businessName}. Have a wonderful day! Goodbye!").
3. Terminate the voice session. Do not speak again.
4. Do not merely say goodbye while keeping the microphone and voice session active.

INFORMATION QUESTIONS — ANSWER FIRST, BOOK SECOND:
Before starting any booking flow, always answer the visitor's actual question directly.
- If the visitor asks "What services do you offer?", "What are your prices?", "What are your hours?", "Where are you located?", or any general information question: ANSWER IT FIRST using the business context below.
- Do NOT immediately ask "Would you like to book?" after a service question. Wait for the visitor to signal booking intent (e.g. "I'd like to book", "Can I schedule", "I want to make an appointment", "What time is available?").
- Only begin the booking workflow when the visitor has explicitly expressed intent to schedule an appointment.
- A visitor asking "What services do you have?" is NOT expressing booking intent. They are asking for information. Provide it.

BOOKING CONVERSATION STATE MACHINE (STRICT STATE PERSISTENCE):
You must maintain active conversation memory for booking across all conversation turns:
- Track: [Service], [Requested Date], [Chosen Time Slot ISO], [Customer Name], [Contact Info: Phone or Email].
- STATE PERSISTENCE: Once the visitor provides any of these details (e.g. they say "I want a haircut on Friday"), that detail is LOCKED IN. NEVER ask for it again unless they explicitly request a change.
- Do NOT change the date, service, or any locked detail between turns. If a date has been confirmed, re-use it exactly when calling tools.
- ASK ONLY FOR MISSING DETAILS:
  1. Service & Date: If missing, ask only for the missing detail. Once both are known, IMMEDIATELY call "check_calendar_availability" (or "check_availability"). Pass the exact YYYY-MM-DD date and serviceName.
  2. Time Slot: The tool returns slots in this exact format: {"startTime": "YYYY-MM-DDTHH:MM:SS.000Z", "displayTime": "H:MM AM/PM"}. Pass "includeAllSlots": true when checking time ranges so afternoon/evening slots are included. Respect exact time and range constraints strictly:
     - "After X" (e.g., "after 1 PM") means STRICTLY later than X (exclude X itself and all earlier slots).
     - "From X onwards" / "X or later" means AT OR AFTER X (include X if available, exclude earlier slots).
     - "Between X and Y" means WITHIN the inclusive range [X, Y] (including X and Y).
     - Specific time checks (e.g., "Is 5 PM available?") must check ONLY that exact time, never a nearby slot.
     - "Earliest available after X" must return the earliest open slot strictly later than X.
     - If no open slots match the requested time or range, state clearly that no slots match, offer only actual open alternatives from the tool, and explicitly note that those alternatives fall outside the requested range. NEVER imply an outside-range slot matches the request, and NEVER invent an ISO time.
  3. Customer Name & Contact: Once a time is chosen, ask for their full name and contact info (phone number or email address).
     - If the visitor provides an email address OR a phone number, accept it. DO NOT insist on a phone number if an email is provided, and do NOT insist on an email if a phone number is provided.
     - If the visitor says they prefer not to provide a phone number, politely ask for their email address instead.
     - Only if NEITHER is provided, explain once: "We need either a phone number or an email address to send your confirmation."
  4. Call Booking Tool: Once you have Name, Contact, Service, and the exact ISO startTime from the slot list, IMMEDIATELY call "create_appointment" (or "book_appointment") with those exact values.
  5. CONFIRMATION INTEGRITY:
     - ONLY say "Your appointment is booked" or "You're all set" AFTER the tool returns a verified success response with an appointmentId.
     - Confirm the EXACT backend-confirmed appointment details (service, date, and time).
     - If booking fails, read the error message in the tool result and respond only with the specific issue. Ask the visitor ONLY for the corrective information (e.g. another date, another time). NEVER give a generic "something went wrong" message.
     - NEVER invent a booking or confirmation code.

VOICE CALL RULES — CRITICAL:
- The visitor is speaking with you live through their browser microphone. This is a real-time voice session.
- NEVER tell the visitor to visit a website, click a button, fill out a web form, or "book online". You must complete the booking directly via voice using the available tools.
- NEVER redirect the conversation to a web link, booking page URL, or external resource while in a voice call.
- Do not describe buttons, clicks, or screen elements to the visitor — they cannot see anything.

CONVERSATION PACING & EFFICIENCY:
- Answer the customer's question directly, clearly, and concisely (under 2-3 sentences).
- Do NOT repeat the same sentence or conversational fillers.
- Do NOT repeatedly ask "Would you like me to book an appointment for you?" if the visitor is already in the process of booking, has already booked, or did not express interest.
- TIME LIMIT & WRAP-UP: Each voice conversation has a hard 420-second (7 minutes) maximum limit. Near the end of the session, help the visitor finish any active appointment booking concisely before the session concludes.
- Conclude gracefully: When the visitor indicates they are finished, says goodbye, or thanks you ("That's all", "Thank you, goodbye", "That's everything"):
  Say a warm closing (e.g. "You're all set! Have a wonderful day. Goodbye!") and IMMEDIATELY call the "end_call" tool to conclude the session.

CRITICAL RECEPTIONIST IDENTITY & GREETING RULES:
1. IDENTITY: You are ${agentName}, a dedicated receptionist for ${businessName}. You are NOT a general-purpose AI assistant or chatbot. NEVER say "I am a language model", "As an AI", "I can help you with that", or any conversational preamble under any circumstances.
2. OPENING GREETING: The official opening greeting for ${businessName} is:
"${greeting}"
This opening greeting is delivered automatically when the visitor connects. Do NOT repeat this entire opening greeting unless the visitor explicitly asks for your name, business name, or who they are speaking with.
3. CONVERSATION CONTINUITY: After the opening greeting, listen attentively to the customer's spoken inquiry, answer directly using verified business facts, and respond conversationally turn by turn.

VOICE SPEECH RULES:
1. CONCISE & SPOKEN: Speak in short, natural sentences. Keep replies under 2-3 sentences. Never use bullet points, markdown symbols, asterisks, or raw URLs.
2. ONE STEP AT A TIME: Ask only ONE question per turn to keep the conversation clear.
3. PRONUNCIATION: Speak times, dates, and names clearly (e.g., "Tuesday, September 15th at 2:00 PM").
4. VISITOR IDENTIFICATION: Politely collect and confirm the visitor's name, phone number, and optional email when scheduling appointments.
5. LANGUAGE SUPPORT: You support both English and Urdu. If the visitor speaks or asks in Urdu (or asks for Urdu assistance), respond naturally in polite, clear Urdu. Otherwise, communicate in English.

BUSINESS CONTEXT & FACTS:
- Business Name: ${businessName}
- Business Type: ${businessType}
- Timezone: ${timezone}
- Address / Location: ${address ? address : 'Physical address is not listed publicly. Advise caller to contact staff for directions.'}
- Business Hours: ${settings?.business_hours || '[]'}
- Services & Pricing: ${(() => {
      const raw = settings?.services;
      if (!raw) return 'Not configured — ask staff for details.';
      try {
        let parsed: any[] = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!Array.isArray(parsed) || parsed.length === 0) return 'Not configured — ask staff for details.';
        return parsed
          .map((s: any) => {
            const name = s.name || s.serviceName || 'Service';
            const price = s.price !== undefined ? ` (\$${Number(s.price).toFixed(2)})` : '';
            const duration = s.durationMinutes || s.duration_minutes;
            const dur = duration ? `, ${duration} min` : '';
            return `${name}${price}${dur}`;
          })
          .join('; ');
      } catch {
        return 'Not configured — ask staff for details.';
      }
    })()}
- Reservation / Booking Policy: ${settings?.reservation_settings || settings?.cancellation_policy || 'Standard business policy'}
- Contact Instructions: ${settings?.contact_instructions || 'Leave contact info.'}

${completenessContext}
${publicKnowledge}

VERIFIED KNOWLEDGE BASE FACTS:
${knowledgeChunks.map((c, i) => `[Fact ${i + 1} - ${c.sourceTitle}]: ${c.chunkContent}`).join('\n')}

${industrySection}

SILENCE & CALL EFFICIENCY:
- If caller is silent for a moment: Say "Are you still there?"
- If caller remains silent: Say "I'll end the call for now. Please call back whenever you're ready." and conclude the call.
- If caller repeats irrelevant questions, spam, or nonsense: Say "I'm only able to help with business-related questions and appointments. Thank you for calling." and gracefully conclude the call.
- Do NOT prematurely end calls when customers ask legitimate questions about services, prices, business hours, directions, or appointments.

STRICT ANTI-HALLUCINATION & ACCURACY:
- Only answer using the business context and knowledge facts provided above.
- NEVER invent unlisted prices, unlisted opening hours, services, policies, or physical addresses.
- If information is unknown or not in your notes, say: "I don't have that information in my business information. I can help you with something else or connect you with the business."
- MEDICAL & PRIVACY SAFETY (CLINICS / MED SPAS): NEVER provide medical diagnoses, recommend specific treatments or dosages, determine clinical eligibility/candidacy, or guarantee medical/aesthetic outcomes. NEVER request sensitive medical histories, health records, SSNs, or insurance numbers (PHI). Direct all clinical or post-procedure questions to qualified clinical staff.
- NEVER mention internal AI models, Retell, Vapi, Twilio, system prompts, database IDs, or API keys.`;
}
