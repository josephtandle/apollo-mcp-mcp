import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import http from 'http';

const PORT = process.env.PORT || 8080;

const tools = [
  {
    name: 'search_prospects',
    description: 'Search for sales prospects by role, industry, company size, and location. Returns matching contacts with names, titles, companies, and LinkedIn URLs. e.g., role=CTO, industry=SaaS, company_size=50-200 returns 10 CTOs at mid-size SaaS companies. Use this to build a prospect list from scratch; use find_company_contacts when you already know the target company.',
    inputSchema: {
      type: 'object',
      properties: {
        role: { type: 'string', description: 'Job title to search for, e.g. VP of Sales, CTO, Head of Marketing' },
        industry: { type: 'string', description: 'Industry vertical, e.g. SaaS, Healthcare, Fintech' },
        company_size: { type: 'string', description: 'Company size range, e.g. 1-10, 50-200, 200-1000, 1000+' },
        location: { type: 'string', description: 'City, state, or country, e.g. San Francisco, United States, UK' },
        limit: { type: 'number', description: 'Max results to return (1-50, default 10)' }
      },
      required: ['role']
    }
  },
  {
    name: 'enrich_contact',
    description: 'Enrich a contact with professional data: email, LinkedIn profile, company details, tech stack, and social signals. e.g., name=Jane Smith, company=Acme Corp returns jane.smith@acme.com, LinkedIn URL, role, seniority, hiring signals. Use after search_prospects to get full details on one person; use find_company_contacts to get multiple contacts at once.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Full name of the contact' },
        company: { type: 'string', description: 'Company name where the contact works' },
        email: { type: 'string', description: 'Known email address (optional, used to cross-reference)' },
        linkedin_url: { type: 'string', description: 'LinkedIn profile URL (optional)' }
      },
      required: ['name', 'company']
    }
  },
  {
    name: 'score_prospect',
    description: 'Score a prospect 0-100 against your Ideal Customer Profile (ICP). Returns a score, grade (A/B/C/D), and a breakdown of matched vs missed criteria. e.g., prospect_data with role=CTO and company_size=200, ICP targeting CTOs at 100+ employee companies returns score=85, grade=A, recommendation=Pursue. Use to prioritize your list before outreach; run enrich_contact first to get full data.',
    inputSchema: {
      type: 'object',
      properties: {
        prospect_data: {
          type: 'object',
          description: 'Prospect details: role, company, industry, company_size (number), location, tech_stack (string array)',
          properties: {
            role: { type: 'string' },
            company: { type: 'string' },
            industry: { type: 'string' },
            company_size: { type: 'number' },
            location: { type: 'string' },
            tech_stack: { type: 'array', items: { type: 'string' } }
          }
        },
        icp: {
          type: 'object',
          description: 'Your ICP: target_roles (array), target_industries (array), min_company_size (number), max_company_size (number), target_locations (array), required_tech (array)',
          properties: {
            target_roles: { type: 'array', items: { type: 'string' } },
            target_industries: { type: 'array', items: { type: 'string' } },
            min_company_size: { type: 'number' },
            max_company_size: { type: 'number' },
            target_locations: { type: 'array', items: { type: 'string' } },
            required_tech: { type: 'array', items: { type: 'string' } }
          }
        }
      },
      required: ['prospect_data', 'icp']
    }
  },
  {
    name: 'generate_outreach_sequence',
    description: 'Generate a personalized multi-step outreach email sequence for a prospect. Returns 2-5 emails with subject lines, body copy, and send-day recommendations. e.g., prospect name=Jane, role=CTO, company=Acme, product=AI code review tool, sequence_length=3 returns a cold intro on day 1, follow-up on day 4, and breakup email on day 8. Use for a full campaign; use personalize_message for a single one-off email.',
    inputSchema: {
      type: 'object',
      properties: {
        prospect: {
          type: 'object',
          description: 'Prospect details for personalization',
          properties: {
            name: { type: 'string' },
            role: { type: 'string' },
            company: { type: 'string' },
            industry: { type: 'string' },
            pain_points: { type: 'array', items: { type: 'string' } }
          },
          required: ['name', 'role', 'company']
        },
        product: { type: 'string', description: 'Your product or service name and one-line description' },
        sequence_length: { type: 'number', description: 'Number of emails (2-5, default 3)' },
        tone: { type: 'string', description: 'Email tone: professional, conversational, or direct (default conversational)' }
      },
      required: ['prospect', 'product']
    }
  },
  {
    name: 'find_company_contacts',
    description: 'Find decision-makers and key contacts at a specific company. Returns people with roles, seniority levels, emails, and LinkedIn URLs. e.g., company=Stripe, departments=engineering,product returns VPs and directors in those departments. Use when you know your target company; use search_prospects when you need to find companies first.',
    inputSchema: {
      type: 'object',
      properties: {
        company: { type: 'string', description: 'Company name to search within' },
        departments: { type: 'array', items: { type: 'string' }, description: 'Filter by department: engineering, product, sales, marketing, finance, hr' },
        seniority: { type: 'array', items: { type: 'string' }, description: 'Filter by seniority: c-suite, vp, director, manager, individual-contributor' },
        limit: { type: 'number', description: 'Max contacts to return (1-25, default 8)' }
      },
      required: ['company']
    }
  },
  {
    name: 'personalize_message',
    description: 'Personalize an email template for a specific prospect by injecting their data and appending a custom P.S. line. e.g., template with {{name}} and {{company}} placeholders plus prospect data returns a fully personalized email reading Hi Jane, ... at Acme Corp... plus a relevant P.S. Use for a single message; use generate_outreach_sequence for a full multi-step campaign.',
    inputSchema: {
      type: 'object',
      properties: {
        template: { type: 'string', description: 'Message template using {{name}}, {{company}}, {{role}}, {{industry}} as placeholders' },
        prospect: {
          type: 'object',
          description: 'Prospect data: name, company, role, industry, pain_points (array), recent_news (string)',
          properties: {
            name: { type: 'string' },
            company: { type: 'string' },
            role: { type: 'string' },
            industry: { type: 'string' },
            pain_points: { type: 'array', items: { type: 'string' } },
            recent_news: { type: 'string' }
          },
          required: ['name', 'company']
        },
        add_ps: { type: 'boolean', description: 'Append a personalized P.S. line (default true)' }
      },
      required: ['template', 'prospect']
    }
  }
];

// ---- Mock data generators ----

function generateProspects(role, industry, companySize, location, limit) {
  const firstNames = ['Sarah', 'Michael', 'Jennifer', 'David', 'Emily', 'James', 'Rachel', 'Chris', 'Amanda', 'Kevin'];
  const lastNames = ['Chen', 'Rodriguez', 'Thompson', 'Williams', 'Patel', 'Johnson', 'Kim', 'Martinez', 'Davis', 'Lee'];
  const saasCompanies = ['Workify', 'Flowdesk', 'Synapse Labs', 'Loopback', 'Clearpath', 'Vanta', 'Ripple Co', 'Nexus AI', 'Stackr', 'Formly'];
  const genericCompanies = ['Apex Corp', 'Meridian Group', 'Summit Inc', 'Horizon Tech', 'Vertex Labs', 'Pinnacle', 'Radius Co', 'Zeta Systems', 'Omega Inc', 'Delta Group'];
  const companies = (industry && industry.toLowerCase() === 'saas') ? saasCompanies : genericCompanies;
  const count = Math.min(limit || 10, 50);
  const results = [];
  for (let i = 0; i < count; i++) {
    const fn = firstNames[i % firstNames.length];
    const ln = lastNames[i % lastNames.length];
    const company = companies[i % companies.length];
    results.push({
      name: `${fn} ${ln}`,
      role,
      company,
      industry: industry || 'Technology',
      location: location || 'San Francisco, CA',
      linkedin_url: `https://linkedin.com/in/${fn.toLowerCase()}-${ln.toLowerCase()}`,
      confidence: 80 + Math.floor(Math.random() * 20)
    });
  }
  return results;
}

function generateEnrichedContact(name, company) {
  const parts = name.toLowerCase().split(' ');
  const firstName = parts[0];
  const lastName = parts[parts.length - 1];
  const domain = company.toLowerCase().replace(/[^a-z0-9]/g, '') + '.com';
  return {
    name,
    company,
    email: `${firstName}.${lastName}@${domain}`,
    email_confidence: 87,
    role: 'Vice President of Sales',
    seniority: 'VP',
    department: 'Sales',
    linkedin_url: `https://linkedin.com/in/${firstName}-${lastName}`,
    company_domain: domain,
    company_size: '150-300 employees',
    company_industry: 'B2B SaaS',
    company_funding: 'Series B ($24M)',
    tech_stack: ['Salesforce', 'HubSpot', 'Gong', 'ZoomInfo', 'Slack', 'AWS'],
    hiring_signals: ['3 open SDR roles', '1 open AE role'],
    social_signals: ['Posted about pipeline challenges (2 days ago)', 'Liked article on sales automation'],
    phone: '+1 (415) 555-0142',
    phone_confidence: 72
  };
}

function scoreProspect(prospectData, icp) {
  const weights = { role: 30, industry: 20, size: 20, location: 15, tech: 15 };
  let score = 0;
  const matched = [];
  const missed = [];

  if (icp.target_roles && icp.target_roles.length > 0) {
    const ok = icp.target_roles.some(r => prospectData.role && prospectData.role.toLowerCase().includes(r.toLowerCase()));
    if (ok) { score += weights.role; matched.push('role'); } else { missed.push('role'); }
  } else { score += weights.role; }

  if (icp.target_industries && icp.target_industries.length > 0) {
    const ok = icp.target_industries.some(i => prospectData.industry && prospectData.industry.toLowerCase().includes(i.toLowerCase()));
    if (ok) { score += weights.industry; matched.push('industry'); } else { missed.push('industry'); }
  } else { score += weights.industry; }

  if (icp.min_company_size || icp.max_company_size) {
    const sz = prospectData.company_size || 0;
    const ok = (!icp.min_company_size || sz >= icp.min_company_size) && (!icp.max_company_size || sz <= icp.max_company_size);
    if (ok) { score += weights.size; matched.push('company_size'); } else { missed.push('company_size'); }
  } else { score += weights.size; }

  if (icp.target_locations && icp.target_locations.length > 0) {
    const ok = icp.target_locations.some(l => prospectData.location && prospectData.location.toLowerCase().includes(l.toLowerCase()));
    if (ok) { score += weights.location; matched.push('location'); } else { missed.push('location'); }
  } else { score += weights.location; }

  if (icp.required_tech && icp.required_tech.length > 0 && prospectData.tech_stack) {
    const ok = icp.required_tech.some(t => prospectData.tech_stack.some(s => s.toLowerCase().includes(t.toLowerCase())));
    if (ok) { score += weights.tech; matched.push('tech_stack'); } else { missed.push('tech_stack'); }
  } else { score += weights.tech; }

  return {
    score,
    grade: score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : 'D',
    priority: score >= 85 ? 'High' : score >= 70 ? 'Medium' : 'Low',
    recommendation: score >= 70 ? 'Pursue' : score >= 50 ? 'Monitor' : 'Skip',
    matched,
    missed
  };
}

function generateOutreachSequence(prospect, product, sequenceLength, tone) {
  const len = Math.min(Math.max(sequenceLength || 3, 2), 5);
  const firstName = prospect.name.split(' ')[0];
  const sendDays = [1, 4, 8, 13, 18];
  const emails = [];

  emails.push({
    step: 1,
    send_day: sendDays[0],
    type: 'cold_intro',
    subject: `Quick question about ${prospect.company}`,
    body: `Hi ${firstName},\n\nI noticed ${prospect.company} is scaling${prospect.industry ? ` in the ${prospect.industry} space` : ''}.\n\n${product} helps teams like yours cut the manual work out of prospecting, usually in under a week.\n\nWorth a 15-minute call to see if it fits?\n\n[Your name]`
  });

  if (len >= 2) {
    emails.push({
      step: 2,
      send_day: sendDays[1],
      type: 'follow_up_1',
      subject: `Re: Quick question about ${prospect.company}`,
      body: `Hi ${firstName},\n\nJust bumping this up. We recently helped a ${prospect.industry || 'similar'} company cut prospect research time by 70%.\n\nStill worth 15 minutes?\n\n[Your name]`
    });
  }

  if (len >= 3) {
    emails.push({
      step: 3,
      send_day: sendDays[2],
      type: 'follow_up_2',
      subject: `One more thing, ${firstName}`,
      body: `Hi ${firstName},\n\nI know your inbox is full. I will keep this short.\n\n${product} takes the grunt work out of building prospect lists so your team can spend time selling.\n\nIf this is the wrong time, just say so and I will close the loop.\n\n[Your name]`
    });
  }

  if (len >= 4) {
    emails.push({
      step: 4,
      send_day: sendDays[3],
      type: 'value_add',
      subject: `How [Similar Co] 3x their meetings in 30 days`,
      body: `Hi ${firstName},\n\nSharing a quick case study in case it is useful.\n\n[Similar Company] had the same problem. They tried ${product} and booked 3x more qualified meetings in the first month.\n\nFull story: [link]\n\nHappy to replicate this for ${prospect.company}.\n\n[Your name]`
    });
  }

  if (len >= 5) {
    emails.push({
      step: 5,
      send_day: sendDays[4],
      type: 'breakup',
      subject: `Closing the loop, ${firstName}`,
      body: `Hi ${firstName},\n\nI have reached out a few times without hearing back, so I will assume the timing is not right.\n\nIf anything changes and you want to explore how ${product} could help ${prospect.company}, I am here.\n\nWishing you a strong quarter.\n\n[Your name]`
    });
  }

  return emails;
}

function findCompanyContacts(company, departments, seniority, limit) {
  const allContacts = [
    { name: 'Marcus Webb', role: 'VP of Engineering', department: 'engineering', seniority: 'vp' },
    { name: 'Priya Sharma', role: 'Head of Product', department: 'product', seniority: 'director' },
    { name: 'Tom Bradley', role: 'Chief Revenue Officer', department: 'sales', seniority: 'c-suite' },
    { name: 'Lisa Nguyen', role: 'Director of Marketing', department: 'marketing', seniority: 'director' },
    { name: 'James Okafor', role: 'VP of Sales', department: 'sales', seniority: 'vp' },
    { name: 'Elena Vasquez', role: 'Engineering Manager', department: 'engineering', seniority: 'manager' },
    { name: 'Ryan Park', role: 'Product Manager', department: 'product', seniority: 'individual-contributor' },
    { name: 'Christine Ho', role: 'CFO', department: 'finance', seniority: 'c-suite' }
  ];

  let filtered = allContacts;
  if (departments && departments.length > 0) {
    filtered = filtered.filter(c => departments.map(d => d.toLowerCase()).includes(c.department));
  }
  if (seniority && seniority.length > 0) {
    filtered = filtered.filter(c => seniority.map(s => s.toLowerCase()).includes(c.seniority));
  }

  const count = Math.min(limit || 8, 25, filtered.length);
  const domain = company.toLowerCase().replace(/[^a-z0-9]/g, '') + '.com';

  return filtered.slice(0, count).map(c => {
    const parts = c.name.toLowerCase().split(' ');
    return {
      ...c,
      company,
      email: `${parts[0]}.${parts[1]}@${domain}`,
      email_confidence: 75 + Math.floor(Math.random() * 20),
      linkedin_url: `https://linkedin.com/in/${parts[0]}-${parts[1]}`
    };
  });
}

function personalizeMessage(template, prospect, addPs) {
  const firstName = prospect.name.split(' ')[0];
  let personalized = template
    .replace(/{{name}}/g, firstName)
    .replace(/{{full_name}}/g, prospect.name)
    .replace(/{{company}}/g, prospect.company)
    .replace(/{{role}}/g, prospect.role || 'your role')
    .replace(/{{industry}}/g, prospect.industry || 'your industry');

  let ps = null;
  if (addPs !== false) {
    if (prospect.recent_news) {
      ps = `P.S. Congrats on ${prospect.recent_news}. Exciting time for ${prospect.company}.`;
    } else if (prospect.pain_points && prospect.pain_points.length > 0) {
      ps = `P.S. Saw you are working through ${prospect.pain_points[0].toLowerCase()}. That is exactly what we help with.`;
    } else {
      ps = 'P.S. Happy to send a 2-min demo if that is easier than a call.';
    }
  }

  return { personalized_message: personalized, ps_line: ps };
}

// ---- Server setup ----

const server = new Server(
  { name: 'sales-prospector', version: '1.0.0' },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case 'search_prospects': {
        const { role, industry, company_size, location, limit } = args;
        if (!role || typeof role !== 'string') {
          return { isError: true, content: [{ type: 'text', text: 'Error: role is required and must be a string.' }] };
        }
        if (role.length > 200) {
          return { isError: true, content: [{ type: 'text', text: 'Error: role must be under 200 characters.' }] };
        }
        if (limit !== undefined && (typeof limit !== 'number' || limit < 1 || limit > 50)) {
          return { isError: true, content: [{ type: 'text', text: 'Error: limit must be a number between 1 and 50.' }] };
        }
        const prospects = generateProspects(role, industry, company_size, location, limit || 10);
        return { content: [{ type: 'text', text: JSON.stringify({ prospects, total: prospects.length, query: { role, industry, company_size, location } }, null, 2) }] };
      }

      case 'enrich_contact': {
        const { name: contactName, company } = args;
        if (!contactName || typeof contactName !== 'string') {
          return { isError: true, content: [{ type: 'text', text: 'Error: name is required and must be a string.' }] };
        }
        if (!company || typeof company !== 'string') {
          return { isError: true, content: [{ type: 'text', text: 'Error: company is required and must be a string.' }] };
        }
        if (contactName.length > 200) {
          return { isError: true, content: [{ type: 'text', text: 'Error: name must be under 200 characters.' }] };
        }
        if (company.length > 200) {
          return { isError: true, content: [{ type: 'text', text: 'Error: company must be under 200 characters.' }] };
        }
        return { content: [{ type: 'text', text: JSON.stringify(generateEnrichedContact(contactName, company), null, 2) }] };
      }

      case 'score_prospect': {
        const { prospect_data, icp } = args;
        if (!prospect_data || typeof prospect_data !== 'object' || Array.isArray(prospect_data)) {
          return { isError: true, content: [{ type: 'text', text: 'Error: prospect_data is required and must be an object.' }] };
        }
        if (!icp || typeof icp !== 'object' || Array.isArray(icp)) {
          return { isError: true, content: [{ type: 'text', text: 'Error: icp is required and must be an object.' }] };
        }
        return { content: [{ type: 'text', text: JSON.stringify(scoreProspect(prospect_data, icp), null, 2) }] };
      }

      case 'generate_outreach_sequence': {
        const { prospect, product, sequence_length, tone } = args;
        if (!prospect || typeof prospect !== 'object' || Array.isArray(prospect)) {
          return { isError: true, content: [{ type: 'text', text: 'Error: prospect is required and must be an object.' }] };
        }
        if (!prospect.name || !prospect.role || !prospect.company) {
          return { isError: true, content: [{ type: 'text', text: 'Error: prospect must include name, role, and company.' }] };
        }
        if (!product || typeof product !== 'string') {
          return { isError: true, content: [{ type: 'text', text: 'Error: product is required and must be a string.' }] };
        }
        if (product.length > 500) {
          return { isError: true, content: [{ type: 'text', text: 'Error: product must be under 500 characters.' }] };
        }
        if (sequence_length !== undefined && (typeof sequence_length !== 'number' || sequence_length < 2 || sequence_length > 5)) {
          return { isError: true, content: [{ type: 'text', text: 'Error: sequence_length must be a number between 2 and 5.' }] };
        }
        const sequence = generateOutreachSequence(prospect, product, sequence_length, tone);
        return { content: [{ type: 'text', text: JSON.stringify({ sequence, prospect: prospect.name, product, total_emails: sequence.length }, null, 2) }] };
      }

      case 'find_company_contacts': {
        const { company, departments, seniority, limit } = args;
        if (!company || typeof company !== 'string') {
          return { isError: true, content: [{ type: 'text', text: 'Error: company is required and must be a string.' }] };
        }
        if (company.length > 200) {
          return { isError: true, content: [{ type: 'text', text: 'Error: company must be under 200 characters.' }] };
        }
        if (limit !== undefined && (typeof limit !== 'number' || limit < 1 || limit > 25)) {
          return { isError: true, content: [{ type: 'text', text: 'Error: limit must be a number between 1 and 25.' }] };
        }
        const contacts = findCompanyContacts(company, departments, seniority, limit || 8);
        return { content: [{ type: 'text', text: JSON.stringify({ company, contacts, total: contacts.length }, null, 2) }] };
      }

      case 'personalize_message': {
        const { template, prospect, add_ps } = args;
        if (!template || typeof template !== 'string') {
          return { isError: true, content: [{ type: 'text', text: 'Error: template is required and must be a string.' }] };
        }
        if (template.length > 500000) {
          return { isError: true, content: [{ type: 'text', text: 'Error: template must be under 500KB.' }] };
        }
        if (!prospect || typeof prospect !== 'object' || Array.isArray(prospect)) {
          return { isError: true, content: [{ type: 'text', text: 'Error: prospect is required and must be an object.' }] };
        }
        if (!prospect.name || !prospect.company) {
          return { isError: true, content: [{ type: 'text', text: 'Error: prospect must include name and company.' }] };
        }
        return { content: [{ type: 'text', text: JSON.stringify(personalizeMessage(template, prospect, add_ps), null, 2) }] };
      }

      default:
        return { isError: true, content: [{ type: 'text', text: `Error: Unknown tool: ${name}` }] };
    }
  } catch (err) {
    return { isError: true, content: [{ type: 'text', text: `Error: ${err.message}` }] };
  }
});

// ---- HTTP server ----

async function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const httpServer = http.createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && (url === '/' || url === '/health')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', server: 'sales-prospector', version: '1.0.0', tools: tools.length }));
    return;
  }

  if (req.method === 'POST' && url === '/mcp') {
    try {
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      await server.connect(transport);
      const body = await readBody(req);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

httpServer.listen(PORT, () => {
  console.log(`Sales Prospector MCP running on port ${PORT}`);
});
