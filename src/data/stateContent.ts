/**
 * STATE PAGE ENRICHMENT AND FAQ (Release 2, 2026-12-11; audit item 11b, 2026-12-09)
 * ===================================================================================
 *
 * Extra buyer copy and four FAQs for the four home-region state pages only (Ohio, Indiana, Kentucky,
 * West Virginia), keyed by stateSlug. The 8 depot states have no entry and render nothing new.
 *
 * Source: UDO Project/.outputs/content/drafts/2026-12-11-r2-state-and-calculator-copy.md, with the
 * three required edits from 2026-12-11-r2-fact-check.md section 2 applied (Marion County scope,
 * Inner Bluegrass karst, local floodplain manager). Fact-check ledger entries: locations/ohio,
 * locations/indiana, locations/kentucky, locations/west-virginia (2026-12-11).
 *
 * LINKS. A link is written inline as [label](href). The state page renders it as an anchor. The
 * FAQPage JSON-LD gets plainText(), which keeps the label and drops the href, so every answer names
 * the page in words ("our price tool", "our Ohio permit page") and still reads cleanly as text.
 *
 * WINTER LINE. Only ever through winterNoticeSuffix from seasonalNotices.ts, right after the locked
 * two-weeks copy. Never typed here. The Ohio and West Virginia winter Q and A pairs show all year
 * (owner-side decision 2026-12-11); only the official winter sentence inside them is seasonal.
 *
 * NO PRICE FIGURE. A state is not a ZIP, so nothing here may carry a dollar amount. The copy only
 * points to /price/, which prices every ZIP in exactly these four states.
 */
import { winterNoticeSuffix } from './seasonalNotices';

export interface StateFaq { q: string; a: string }

export interface StateContent {
  heading: string;
  paragraphs: string[];
  faqs: StateFaq[];
}

/** The locked delivery line plus the seasonal suffix. One place, so no placement can drift. */
const DELIVERY_LINE =
  `Almost all deliveries take about two weeks, and we will give you an honest window before you commit.${winterNoticeSuffix}`;

export const stateContent: Record<string, StateContent> = {
  ohio: {
    heading: 'Buying a container in Ohio',
    paragraphs: [
      'We stock used 20ft, 40ft and 40ft High Cube containers, all Wind and Water Tight. A 10ft is a special request, and so is a new or Cargo Worthy unit. Ask on the quote form and we will tell you what we can find.',
      'Start with your ZIP. Our [price tool](/price/) shows the average starting price for each size we stock, delivered to that ZIP. Your quote may be more or less. If you would rather have someone look at your site first, use the [quote form](/quote/).',
      `Plan the ground before you plan the date. The truck needs a long, straight, firm approach, and the box needs a level spot that stays out of standing water. Gravel is the surest base. A yard that holds a truck in August can rut in March. ${DELIVERY_LINE}`,
      'East of Cleveland, Lake and Geauga counties sit in the lake-effect snow belt. If your site is there, leave some slack in a winter plan.',
    ],
    faqs: [
      {
        q: 'Is a container delivered to Cleveland handled differently from one delivered to Cincinnati?',
        a: 'Only in where it ships from. Cincinnati, Dayton and Columbus are in our home delivery region. Cleveland and Northeast Ohio are served from a depot in our supplier network. You get the same used Wind and Water Tight grade, the same Lifetime Leak Warranty and the same person handling your quote.',
      },
      {
        q: 'Who decides whether I can put a shipping container on my property in Ohio?',
        a: "Your local authority does, and confirming it before you buy is your responsibility. Inside a city or village, start with that municipality's zoning or building office. In unincorporated areas, zoning may be handled by the township or the county, so ask which one covers your parcel. Steel Box Direct does not make permit or zoning determinations. Our [Ohio permit page](/permits/ohio/) lists offices to contact.",
      },
      {
        q: 'Can I see a container price for my Ohio ZIP without calling?',
        a: 'Yes. Enter your ZIP on our [price tool](/price/) at steelboxdirect.com/price/. It shows the average starting price for each size we stock, delivered to that ZIP, and covers ZIPs in Ohio, Indiana, Kentucky and West Virginia. Your quote may be more or less. If a size shows no instant price, request a quote and we will price it.',
      },
      {
        q: 'Does winter slow container delivery in Ohio?',
        a: `It can. ${DELIVERY_LINE} Before the truck comes, clear snow from the route and the drop spot, and mark the corners with stakes tall enough to see over snow. A thaw can leave ground soft that was firm the week before, so gravel helps most in late winter.`,
      },
    ],
  },

  indiana: {
    heading: 'Getting a container delivered in Indiana',
    paragraphs: [
      'Indianapolis is our Indiana market, and the [Indianapolis page](/locations/indiana/indianapolis-shipping-containers/) lists the counties around the city. Those counties are examples, not a fence. We quote by ZIP, so a farm in a county not on the list gets the same answer: here is what we can get to you, and when.',
      'Southern Indiana works the same way. Towns across the Ohio River from Louisville price through the same [price tool](/price/) as any other ZIP. It shows the average starting price for each size we stock, delivered to your ZIP. Your quote may be more or less.',
      'Flat ground is not the same as firm ground. Farm fields and new-build lots around Indianapolis can look level and still hold water after rain or a thaw. If your spot is on a field edge or a lot still under construction, send photos of the route and the spot with your quote request.',
      `${DELIVERY_LINE} Mark the spot with stakes at the four corners and decide which way the doors face before the driver arrives. Changing either later means moving the container.`,
    ],
    faqs: [
      {
        q: 'Do you deliver outside the Indianapolis area?',
        a: 'Yes. The counties listed for Indianapolis are examples, not a limit. We quote by ZIP, and the price reflects how far the delivery runs. Put your ZIP into the price tool or the quote form, and we will tell you what we can get to you and give you an honest delivery window before you commit.',
      },
      {
        q: 'Can a container be delivered to a farm field or a new-build lot in Indiana?',
        a: 'Often, but check the ground first. A loaded truck needs a firm route all the way to the drop spot, and level ground can still be soft after rain or a thaw. Gravel is the most reliable surface. Send photos of the route and the spot with your quote request. If a truck cannot reach the spot safely, a crane-set delivery may be an option.',
      },
      {
        q: 'Who handles zoning for a shipping container in Indiana?',
        a: "The plan commission or planning department for the county or city where the container will sit. For most of Marion County, that is the Indianapolis Department of Metropolitan Development, Division of Planning. If you are in Beech Grove, Lawrence, Southport or Speedway, ask that city as well. Rules vary by place and by how you use the container, and confirming them before you buy is the buyer's responsibility. Steel Box Direct does not make permit or zoning determinations.",
      },
      {
        q: 'What does a shipping container cost delivered in Indiana?',
        a: 'It depends on the size and how far the delivery runs to your ZIP, so there is no single Indiana price. Our [price tool](/price/) shows the average starting price for each size we stock, delivered to the ZIP you enter. Your quote may be more or less.',
      },
    ],
  },

  kentucky: {
    heading: 'What Kentucky buyers should know',
    paragraphs: [
      'Our Kentucky markets are Louisville and Lexington, and two corners of the state are served from neighboring markets. Boone, Kenton and Campbell counties sit across the Ohio River from Cincinnati and are part of our [Cincinnati delivery area](/locations/ohio/cincinnati-shipping-containers/). Boyd and Greenup counties, around Ashland, are part of our [Huntington delivery area](/locations/west-virginia/huntington-shipping-containers/). Anywhere else in the state, we quote by ZIP.',
      'Much of central Kentucky, including the Inner Bluegrass around Lexington, sits on karst, limestone ground that the Kentucky Geological Survey notes can form sinkholes. For a container, the practical point is placement. Keep the box out of and away from any sinkhole or low spot where water gathers after rain. Pick firm, level ground that drains, and send photos of the spot with your quote request if you are unsure.',
      `Our [price tool](/price/) covers Kentucky ZIPs and shows the average starting price for each size we stock, delivered to your ZIP. Your quote may be more or less. ${DELIVERY_LINE}`,
    ],
    faqs: [
      {
        q: 'Do you deliver shipping containers to Northern Kentucky?',
        a: `Yes. Boone, Kenton and Campbell counties are part of our Cincinnati delivery area, across the Ohio River from the city. Delivery is priced by distance to your site, so enter your ZIP on our price tool or send a quote request. ${DELIVERY_LINE}`,
      },
      {
        q: 'Where should a container go on a Kentucky property with sinkholes?',
        a: 'Away from them. Much of central Kentucky, including the Inner Bluegrass around Lexington, is karst, limestone ground where the Kentucky Geological Survey notes sinkholes can form. Keep the container out of and away from any sinkhole, depression or low spot where water collects. Choose firm, level ground that drains, and send photos of the route and the spot with your quote request. We do not assess ground stability; if a spot worries you, ask a local engineer.',
      },
      {
        q: 'Do you deliver to the Ashland area of northeastern Kentucky?',
        a: 'Yes. Boyd and Greenup counties are part of our Huntington, West Virginia delivery area. Ashland, in Boyd County, is quoted the same way as Huntington: by ZIP, with an honest delivery window before you commit.',
      },
      {
        q: 'Who do I ask about zoning for a container in Kentucky?',
        a: "The planning or zoning office for the city or county where the container will sit. Several Kentucky offices are joint city and county planning commissions, so one office may cover both. Confirming the rules before you buy is the buyer's responsibility, and Steel Box Direct does not make permit or zoning determinations. Our [Kentucky permit page](/permits/kentucky/) lists offices to contact.",
      },
    ],
  },

  'west-virginia': {
    heading: 'Container delivery in West Virginia hill country',
    paragraphs: [
      'Our home region reaches into western West Virginia, centered on Huntington and the [tri-state counties around it](/locations/west-virginia/huntington-shipping-containers/). Elsewhere in the state, enter your ZIP on the quote form and we will tell you what we can get to you. The sizes we stock are the used 20ft, the 40ft and the 40ft High Cube.',
      'In West Virginia the road in matters as much as the spot. Steep grades, switchbacks and narrow hollow roads can rule out a standard tilt-bed delivery, and a crane-set may still work. Send photos of the road in, the driveway and the spot with your quote request.',
      "On many hillside lots the flat ground is down by the creek, and that ground may sit in a mapped flood zone. Look your address up on the state's [WV Flood Tool](https://mapwv.gov/flood/) before you pick a spot, and ask your local floodplain manager what applies. Confirming that is the buyer's responsibility.",
      `Enter a West Virginia ZIP on our [price tool](/price/) to see the average starting price for each size we stock, delivered there. Your quote may be more or less. ${DELIVERY_LINE}`,
    ],
    faqs: [
      {
        q: 'Do you deliver shipping containers everywhere in West Virginia?',
        a: `Our home delivery region covers western West Virginia around Huntington, including Cabell, Wayne, Putnam and Lincoln counties. For the rest of the state, send your ZIP through the quote form and we will tell you what we can get to you and when. ${DELIVERY_LINE}`,
      },
      {
        q: 'Can a container truck get up a steep or winding driveway?',
        a: 'Sometimes. A tilt-bed truck needs a long, straight, firm approach, because it sets the box in a line off the back of the bed. Steep grades, tight switchbacks and soft shoulders can rule that out, and ice makes any grade worse. If a truck cannot reach the spot, a crane-set delivery may work instead. Send photos of the road in, the driveway and the spot with your quote request so we can plan before booking.',
      },
      {
        q: 'What if my West Virginia lot is near a creek or river?',
        a: "Check the flood maps before you choose a spot. The state's WV Flood Tool lets you look up an address on the mapped flood zones, and your local floodplain manager can tell you what applies to placing a container there. Confirming that is the buyer's responsibility; Steel Box Direct does not make permit, zoning or floodplain determinations. Wherever it goes, choose firm, level ground out of standing water.",
      },
      {
        q: 'Does winter affect container delivery in West Virginia?',
        a: `Yes, it can. ${DELIVERY_LINE} On hill roads, ice can stop a loaded truck on a grade it handles in summer, so a booked date may move. Keep the route plowed and treated, and tell us about any steep stretch when you request a quote.`,
      },
    ],
  },
};

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Plain text for JSON-LD: [label](href) becomes label. */
export function plainText(s: string): string {
  return s.replace(LINK, '$1');
}

export interface Segment { text: string; href?: string }

/** Split a string into text and link segments for rendering. */
export function linkSegments(s: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of s.matchAll(LINK)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ text: s.slice(last, i) });
    out.push({ text: m[1], href: m[2] });
    last = i + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}

/** The FAQ pairs as plain text, for the FAQPage JSON-LD. Empty for a state with no entry. */
export function stateSchemaFaqs(stateSlug: string): StateFaq[] {
  const entry = stateContent[stateSlug];
  return entry ? entry.faqs.map((f) => ({ q: f.q, a: plainText(f.a) })) : [];
}
