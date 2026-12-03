/**
 * LeadFlow AI — Express Tool Gateway (/api/tools)
 *
 * Authenticates n8n AI Agent tool calls via x-leadflow-secret and executes
 * tenant-scoped business actions gated by Organization.enabledTools.
 */

const express = require('express');
const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');

const router = express.Router();
const prisma = new PrismaClient();

function verifyGatewaySecret(req, res, next) {
    const expected = process.env.LEADFLOW_WEBHOOK_SECRET || 'leadflow_dev_secret';
    const provided = String(req.headers['x-leadflow-secret'] || '').trim();

    if (!provided || provided !== expected) {
        return res.status(401).json({
            success: false,
            error: 'Unauthorized tool gateway request',
        });
    }

    return next();
}

router.use(verifyGatewaySecret);

function parseToolArguments(body) {
    let args = {};
    const rawArgs = body?.arguments;

    if (typeof rawArgs === 'string' && rawArgs.trim()) {
        try {
            const parsed = JSON.parse(rawArgs);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                args = { ...parsed };
            }
        } catch (_err) {
            args.raw_arguments = rawArgs;
        }
    } else if (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
        args = { ...rawArgs };
    }

    const flatKeys = [
        'query',
        'search',
        'item_name',
        'item',
        'product_name',
        'size',
        'quantity',
        'total_amount',
        'amount',
        'price',
        'shipping_city',
        'city',
        'address',
        'phone',
        'patient_name',
        'customer_name',
        'name',
        'service',
        'date',
        'slot',
        'notes',
    ];

    for (const key of flatKeys) {
        if (body?.[key] !== undefined && body[key] !== null && args[key] === undefined) {
            args[key] = body[key];
        }
    }

    return args;
}

async function resolveOrganization(organizationKey) {
    const key = String(organizationKey || '').trim();
    if (!key) return null;

    return prisma.organization.findFirst({
        where: {
            OR: [{ id: key }, { slug: key }],
        },
        select: {
            id: true,
            name: true,
            slug: true,
            businessType: true,
            enabledTools: true,
        },
    });
}

async function resolveOrCreateCustomerAndLead({
    organizationId,
    conversationId,
    customerId,
    displayName,
    phone,
    leadScore,
    intent,
    potentialRevenue,
}) {
    let validConvId = null;
    let resolvedCustomerId = null;

    if (conversationId) {
        const conv = await prisma.conversation.findFirst({
            where: { id: String(conversationId), organizationId },
            select: { id: true, customerId: true },
        });
        if (conv) {
            validConvId = conv.id;
            resolvedCustomerId = conv.customerId;
        }
    }

    if (!resolvedCustomerId && customerId) {
        const cust = await prisma.customer.findFirst({
            where: { id: String(customerId), organizationId },
            select: { id: true },
        });
        if (cust) {
            resolvedCustomerId = cust.id;
        }
    }

    const cleanPhone = String(phone || '').trim();
    const cleanName = String(displayName || '').trim();

    if (resolvedCustomerId) {
        if (cleanPhone || cleanName) {
            await prisma.customer.update({
                where: { id: resolvedCustomerId },
                data: {
                    ...(cleanPhone ? { phone: cleanPhone } : {}),
                    ...(cleanName ? { name: cleanName } : {}),
                    lastSeenAt: new Date(),
                },
            });
        }
    } else {
        const normalizedExt = cleanPhone
            ? `tool_${cleanPhone.replace(/[^a-zA-Z0-9]/g, '')}`
            : `tool_${crypto.randomBytes(6).toString('hex')}`;

        const existingByExternal = await prisma.customer.findFirst({
            where: {
                organizationId,
                OR: [
                    ...(cleanPhone ? [{ phone: cleanPhone }] : []),
                    { externalId: normalizedExt },
                ],
            },
            select: { id: true },
        });

        if (existingByExternal) {
            resolvedCustomerId = existingByExternal.id;
            await prisma.customer.update({
                where: { id: resolvedCustomerId },
                data: {
                    ...(cleanPhone ? { phone: cleanPhone } : {}),
                    ...(cleanName ? { name: cleanName } : {}),
                    lastSeenAt: new Date(),
                },
            });
        } else {
            const createdCust = await prisma.customer.create({
                data: {
                    organizationId,
                    channel: 'WHATSAPP',
                    externalId: normalizedExt,
                    name: cleanName || 'LeadFlow Customer',
                    phone: cleanPhone || null,
                },
                select: { id: true },
            });
            resolvedCustomerId = createdCust.id;
        }
    }

    let lead = null;
    if (validConvId) {
        lead = await prisma.lead.findFirst({
            where: { conversationId: validConvId, organizationId },
        });
    }
    if (!lead) {
        lead = await prisma.lead.findFirst({
            where: { organizationId, customerId: resolvedCustomerId },
            orderBy: { createdAt: 'desc' },
        });
    }

    if (lead) {
        lead = await prisma.lead.update({
            where: { id: lead.id },
            data: {
                status: 'QUALIFIED',
                leadScore: Math.max(Number(lead.leadScore) || 0, leadScore),
                ...(intent ? { intent } : {}),
                ...(potentialRevenue > 0 ? { potentialRevenue } : {}),
                lastContactedAt: new Date(),
            },
        });
    } else {
        lead = await prisma.lead.create({
            data: {
                organizationId,
                customerId: resolvedCustomerId,
                ...(validConvId ? { conversationId: validConvId } : {}),
                status: 'QUALIFIED',
                leadScore,
                intent: intent || 'action_completed',
                sentiment: 'positive',
                potentialRevenue: potentialRevenue > 0 ? potentialRevenue : null,
                lastContactedAt: new Date(),
            },
        });
    }

    return {
        validConvId,
        customerId: resolvedCustomerId,
        lead,
    };
}

async function handleLookupProducts(org, args) {
    const query = String(
        args.query || args.search || args.item_name || args.item || args.product_name || ''
    ).trim();

    let kbMatches = [];
    if (query) {
        kbMatches = await prisma.knowledgeItem.findMany({
            where: {
                organizationId: org.id,
                isActive: true,
                OR: [
                    { title: { contains: query, mode: 'insensitive' } },
                    { content: { contains: query, mode: 'insensitive' } },
                ],
            },
            orderBy: { updatedAt: 'desc' },
            take: 5,
            select: {
                id: true,
                title: true,
                content: true,
                category: true,
                tags: true,
            },
        });
    }

    if (kbMatches.length === 0) {
        kbMatches = await prisma.knowledgeItem.findMany({
            where: {
                organizationId: org.id,
                isActive: true,
                category: { in: ['PRODUCT', 'PRICE'] },
            },
            orderBy: { updatedAt: 'desc' },
            take: 5,
            select: {
                id: true,
                title: true,
                content: true,
                category: true,
                tags: true,
            },
        });
    }

    if (kbMatches.length === 0) {
        kbMatches = await prisma.knowledgeItem.findMany({
            where: { organizationId: org.id, isActive: true },
            orderBy: { updatedAt: 'desc' },
            take: 5,
            select: {
                id: true,
                title: true,
                content: true,
                category: true,
                tags: true,
            },
        });
    }

    const catalogProducts = await prisma.product.findMany({
        where: {
            organizationId: org.id,
            isActive: true,
            ...(query
                ? {
                      OR: [
                          { name: { contains: query, mode: 'insensitive' } },
                          { description: { contains: query, mode: 'insensitive' } },
                          { category: { contains: query, mode: 'insensitive' } },
                      ],
                  }
                : {}),
        },
        take: 5,
        select: {
            id: true,
            name: true,
            description: true,
            price: true,
            category: true,
            sku: true,
        },
    });

    const items = [
        ...kbMatches.map((item) => ({
            source: 'knowledge_items',
            id: item.id,
            title: item.title,
            category: item.category,
            content: item.content,
            tags: item.tags,
        })),
        ...catalogProducts.map((p) => ({
            source: 'products',
            id: p.id,
            title: p.name,
            category: p.category || 'PRODUCT',
            price_egp: p.price,
            sku: p.sku,
            content: p.description || `${p.name} - ${p.price} EGP`,
        })),
    ];

    if (items.length === 0) {
        const vectorFallback = await prisma.$queryRaw`
            SELECT id::text AS id, content, metadata
            FROM public.knowledge_base
            WHERE metadata->>'organization_id' = ${org.id}
            ORDER BY id DESC
            LIMIT 5;
        `;
        for (const row of vectorFallback) {
            items.push({
                source: 'knowledge_base',
                id: row.id,
                title: row.metadata?.title || 'Knowledge Entry',
                category: row.metadata?.category || 'PRODUCT',
                content: row.content,
            });
        }
    }

    return {
        success: true,
        organization_id: org.id,
        query: query || null,
        count: items.length,
        items,
    };
}

async function handleCreateOrderDraft(org, context, args) {
    const itemName = String(args.item_name || args.item || args.product_name || '').trim();
    const size = String(args.size || '').trim();
    const quantity = Math.max(1, Math.round(Number(args.quantity) || 1));
    const parsedAmount = Number(args.total_amount ?? args.amount ?? args.price ?? 0);
    const totalAmount = Number.isFinite(parsedAmount) && parsedAmount >= 0 ? parsedAmount : 0;
    const shippingCity = String(args.shipping_city || args.city || args.address || '').trim();
    const phone = String(args.phone || '').trim();
    const customerName = String(args.customer_name || args.name || '').trim();

    if (!itemName || !shippingCity || !phone) {
        return {
            success: false,
            error: 'Missing required order fields. Please collect item_name, shipping_city, and phone from the customer first.',
        };
    }

    const { validConvId, customerId, lead } = await resolveOrCreateCustomerAndLead({
        organizationId: org.id,
        conversationId: context.conversationId,
        customerId: context.customerId,
        displayName: customerName,
        phone,
        leadScore: 90,
        intent: 'order_draft',
        potentialRevenue: totalAmount,
    });

    const orderRef = `ORD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const sizeLabel = size ? ` (Size ${size})` : '';
    const summary = `${orderRef}: ${quantity}x ${itemName}${sizeLabel} | Total: ${totalAmount} EGP | Ship to: ${shippingCity} | Phone: ${phone}`;

    const order = await prisma.order.create({
        data: {
            organizationId: org.id,
            customerId,
            status: 'PENDING',
            totalAmount,
            currency: 'EGP',
            notes: summary,
        },
        select: { id: true, totalAmount: true, currency: true, status: true },
    });

    await prisma.revenueOpportunity.upsert({
        where: { leadId: lead.id },
        create: {
            organizationId: org.id,
            leadId: lead.id,
            title: `Order Draft ${orderRef} — ${quantity}x ${itemName}${sizeLabel}`,
            potentialRevenue: totalAmount,
            leadScore: 90,
            reason: `Customer confirmed ${quantity}x ${itemName}${sizeLabel} for delivery to ${shippingCity} (${phone})`,
            recommendedAction: `Confirm stock and dispatch COD/InstaPay order ${orderRef}`,
            status: 'OPEN',
        },
        update: {
            title: `Order Draft ${orderRef} — ${quantity}x ${itemName}${sizeLabel}`,
            potentialRevenue: totalAmount,
            leadScore: 90,
            reason: `Customer confirmed ${quantity}x ${itemName}${sizeLabel} for delivery to ${shippingCity} (${phone})`,
            recommendedAction: `Confirm stock and dispatch COD/InstaPay order ${orderRef}`,
            status: 'OPEN',
        },
    });

    await prisma.aIAction.create({
        data: {
            organizationId: org.id,
            ...(validConvId ? { conversationId: validConvId } : {}),
            customerId,
            actionType: 'create_order_draft',
            title: `Order Draft Created (${orderRef})`,
            summary,
            isRead: false,
            riskLevel: 'LOW',
            status: 'EXECUTED',
            requiresApproval: false,
            executedAt: new Date(),
            input: { item_name: itemName, size: size || null, quantity, total_amount: totalAmount, shipping_city: shippingCity, phone },
            output: { order_reference: orderRef, order_id: order.id, total_amount: totalAmount },
        },
    });

    return {
        success: true,
        order_reference: orderRef,
        order_id: order.id,
        total_amount: totalAmount,
        currency: 'EGP',
        summary,
    };
}

function resolveDefaultClinicDate(requestedDate) {
    const clean = String(requestedDate || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
        return clean;
    }

    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    // Clinic hours default to Sat–Thu; advance Friday (5) by 1 day to Saturday
    if (d.getUTCDay() === 5) {
        d.setUTCDate(d.getUTCDate() + 1);
    }
    return d.toISOString().slice(0, 10);
}

async function getBookedSlotSet(organizationId) {
    const bookedSet = new Set();

    const bookedActions = await prisma.aIAction.findMany({
        where: {
            organizationId,
            actionType: 'book_appointment',
            status: { in: ['EXECUTED', 'APPROVED', 'PENDING'] },
        },
        select: { input: true, output: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
    });

    for (const action of bookedActions) {
        const slot = action.output?.slot || action.input?.slot;
        if (typeof slot === 'string' && slot.trim()) {
            bookedSet.add(slot.trim().toLowerCase());
        }
    }

    return bookedSet;
}

async function handleCheckAvailableSlots(org, args) {
    const dateStr = resolveDefaultClinicDate(args.date);
    const service = String(args.service || 'Consultation').trim();
    const baseTimes = ['11:00 AM', '01:00 PM', '03:00 PM', '05:00 PM', '07:00 PM'];
    const candidates = baseTimes.map((t) => `${dateStr} ${t}`);

    const bookedSet = await getBookedSlotSet(org.id);
    const availableSlots = candidates.filter((s) => !bookedSet.has(s.toLowerCase()));

    return {
        success: true,
        date: dateStr,
        service,
        timezone: 'Africa/Cairo',
        available_slots: availableSlots,
    };
}

async function handleBookAppointment(org, context, args) {
    const patientName = String(args.patient_name || args.customer_name || args.name || '').trim();
    const phone = String(args.phone || '').trim();
    const service = String(args.service || '').trim();
    const slot = String(args.slot || '').trim();
    const notes = String(args.notes || '').trim();

    if (!patientName || !phone || !service || !slot) {
        return {
            success: false,
            error: 'Missing required booking fields. Please collect patient_name, phone, service, and preferred slot before booking.',
        };
    }

    const bookedSet = await getBookedSlotSet(org.id);
    if (bookedSet.has(slot.toLowerCase())) {
        return {
            success: false,
            error: `Slot "${slot}" is already booked. Please check_available_slots and choose another time.`,
        };
    }

    const parsedFee = Number(args.total_amount ?? args.amount ?? args.price ?? 0);
    const estimatedFee = Number.isFinite(parsedFee) && parsedFee > 0 ? parsedFee : 0;

    const { validConvId, customerId, lead } = await resolveOrCreateCustomerAndLead({
        organizationId: org.id,
        conversationId: context.conversationId,
        customerId: context.customerId,
        displayName: patientName,
        phone,
        leadScore: 90,
        intent: 'appointment_booking',
        potentialRevenue: estimatedFee,
    });

    const bookingRef = `APT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const summary = `${bookingRef}: ${patientName} (${phone}) booked ${service} on ${slot}${notes ? ` | Notes: ${notes}` : ''}`;

    await prisma.revenueOpportunity.upsert({
        where: { leadId: lead.id },
        create: {
            organizationId: org.id,
            leadId: lead.id,
            title: `Appointment ${bookingRef} — ${service} (${slot})`,
            potentialRevenue: estimatedFee,
            leadScore: 90,
            reason: summary,
            recommendedAction: `Confirm appointment ${bookingRef} for ${patientName} at ${slot}`,
            status: 'OPEN',
        },
        update: {
            title: `Appointment ${bookingRef} — ${service} (${slot})`,
            ...(estimatedFee > 0 ? { potentialRevenue: estimatedFee } : {}),
            leadScore: 90,
            reason: summary,
            recommendedAction: `Confirm appointment ${bookingRef} for ${patientName} at ${slot}`,
            status: 'OPEN',
        },
    });

    await prisma.aIAction.create({
        data: {
            organizationId: org.id,
            ...(validConvId ? { conversationId: validConvId } : {}),
            customerId,
            actionType: 'book_appointment',
            title: `Appointment Booked (${bookingRef})`,
            summary,
            isRead: false,
            riskLevel: 'LOW',
            status: 'EXECUTED',
            requiresApproval: false,
            executedAt: new Date(),
            input: { patient_name: patientName, phone, service, slot, notes: notes || null },
            output: { booking_reference: bookingRef, slot, service, patient_name: patientName, phone },
        },
    });

    return {
        success: true,
        booking_reference: bookingRef,
        slot,
        service,
        patient_name: patientName,
        phone,
        summary,
    };
}

/**
 * POST /api/tools/execute
 * Executes tenant-scoped business actions on behalf of WF1 Inbound Sales Agent.
 */
router.post('/execute', async (req, res) => {
    try {
        const body = req.body || {};
        const organizationKey = body.organization_id || body.organizationId || body.tenant_id;
        const conversationId = body.conversation_id || body.conversationId || null;
        const customerId = body.customer_id || body.customerId || null;
        const toolName = String(body.tool_name || body.toolName || '').trim().toLowerCase();

        if (!organizationKey || !toolName) {
            return res.status(200).json({
                success: false,
                error: 'organization_id and tool_name are required',
            });
        }

        const org = await resolveOrganization(organizationKey);
        if (!org) {
            return res.status(200).json({
                success: false,
                error: 'Organization not found',
            });
        }

        const enabledTools = Array.isArray(org.enabledTools) ? org.enabledTools : ['search_kb'];
        if (!enabledTools.includes(toolName)) {
            return res.status(200).json({
                success: false,
                error: `Tool "${toolName}" is not enabled for this organization`,
                enabled_tools: enabledTools,
            });
        }

        const args = parseToolArguments(body);
        const context = { conversationId, customerId };

        if (toolName === 'lookup_products') {
            return res.json(await handleLookupProducts(org, args));
        }
        if (toolName === 'create_order_draft') {
            return res.json(await handleCreateOrderDraft(org, context, args));
        }
        if (toolName === 'check_available_slots') {
            return res.json(await handleCheckAvailableSlots(org, args));
        }
        if (toolName === 'book_appointment') {
            return res.json(await handleBookAppointment(org, context, args));
        }

        return res.status(200).json({
            success: false,
            error: `Unsupported tool "${toolName}"`,
        });
    } catch (error) {
        console.error('[Tools Execute] Error:', error);
        return res.status(500).json({
            success: false,
            error: error.message || 'Tool execution failed',
        });
    }
});

module.exports = router;
