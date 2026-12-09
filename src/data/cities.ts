// src/data/cities.ts
import { CONDITION } from './condition';
import { winterNoticeSuffix } from './seasonalNotices';
import { saleLengthPhrase } from '../lib/cityPage/forSale';

/**
 * The sizes a metro can supply, for a meta description, read from the daily feed (2026-12-09). A
 * leading space when there are sizes, an empty string when the metro does not publish, so a description
 * never names a size the feed has not confirmed. See src/lib/cityPage/forSale.ts.
 */
const sized = (slug: string): string => {
  const lengths = saleLengthPhrase(slug);
  return lengths ? ` ${lengths}` : '';
};

/** Longest meta description a city page may carry. cities.test.ts asserts it. */
export const CITY_META_MAX = 160;

/**
 * Appends the price pointer to a description, only for a metro whose page renders a figure (same
 * feed gate as the sizes) and only when it still fits in CITY_META_MAX characters.
 */
const withPriceTail = (slug: string, base: string): string => {
  const tail = ' See today\'s price.';
  return saleLengthPhrase(slug) && base.length + tail.length <= CITY_META_MAX ? base + tail : base;
};

export interface CityMap {
  bbox: string;
  marker: string;
  title: string;
}

export interface City {
  slug: string;
  city: string;
  /** Full state name, e.g. 'Ohio'. */
  state: string;
  /** Kebab-case state segment for /locations/{stateSlug}/ URLs. */
  stateSlug: string;
  /** 'home' = OH-IN-KY home region · 'depot' = fulfilled via supplier-network depot (bridge copy renders at template level). */
  region: 'home' | 'depot';
  eyebrow: string;
  /**
   * Per-city subheading under the H1, naming the for-sale query and keeping "storage" on the page.
   * Since 2026-12-09 it holds the BASE phrase only and must name NO size: the template appends the
   * sizes the metro can supply, read from the daily feed through citySaleHeading() in
   * src/lib/cityPage/forSale.ts, so a heading can never name a size the feed has not confirmed.
   * cities.test.ts fails on a typed size or a trailing full stop. Never put a price in it.
   */
  saleHeading?: string;
  lede: string;
  delivery: {
    headline: string;
    body: string;
    counties: string[];
  };
  map: CityMap;
  content: {
    h2: string;
    intro: string;
    features: Array<{ title: string; body: string }>;
  };
  stats: Array<{ value: string; label: string }>;
  primaryZips: string[];
  zoning: Array<{ county: string; office: string; url: string }>;
  geography: { interstates: string[]; features: string[] };
  areaProfile: string;
  commonUses: Array<{ label: string; persona: 'farmers' | 'contractors' | 'homeowners' | 'businesses' }>;
  usesIntro: string;
  cta: {
    headline: string;
    body: string;
  };
  seo: {
    title: string;
    description: string;
  };
  /**
   * Sibling city pages linked from the foot of the content section (2026-12-09). Each link carries its
   * own anchor so the same target is not linked with identical text from every page. Only existing
   * city slugs; no self links; cities.test.ts checks both.
   */
  nearby?: Array<{ slug: string; anchor: string }>;
}

export const cities: City[] = [
  {
    slug: 'cincinnati-shipping-containers',
    city: 'Cincinnati',
    state: 'Ohio',
    stateSlug: 'ohio',
    region: 'home',
    eyebrow: 'Cincinnati · Tri-State',
    saleHeading: 'Used shipping and storage containers for sale across the Tri-State',
    lede: 'From the suburbs of Mason to the farms of Brown County, we deliver steel-clad protection to the Queen City. No middleman, no call centers, just local expertise.',
    delivery: {
      headline: 'Hamilton, Clermont, & Warren',
      body: 'Cincinnati is our home market, and we deliver across the Tri-State. The delivered price depends on the distance from the depot to your site, so we quote it to your ZIP. Whether it\'s a tight suburban driveway in Indian Hill or a sprawling field in Bethel, we plan placement and can scout tight or soft sites before scheduling.',
      counties: ['Hamilton County', 'Clermont County', 'Warren County', 'Butler County', 'Boone/Kenton/Campbell (KY)'],
    },
    map: {
      bbox: '-84.712,38.903,-84.312,39.303',
      marker: '39.1031,-84.5120',
      title: 'Cincinnati, OH delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Cincinnati',
      intro: 'The Cincinnati market is flooded with brokers and call centers that have never seen the containers they sell. We\'re different. We\'re a family-owned operation that understands the local landscape.',
      features: [
        { title: 'Priced by Delivery Distance',  body: 'Cincinnati is our home market. What you pay depends on how far the delivery runs from the depot to your site, so every address inside or outside the 275 loop is quoted on its own distance rather than a flat metro rate.' },
        { title: 'Site Visits Available', body: 'Not sure if that 40-footer will fit in your Hyde Park driveway? We can often perform a digital or physical site assessment using local knowledge of the area.' },
        { title: 'Local Delivery Knowledge',  body: 'From Brown to Warren to Butler county, we plan delivery routes for tight or rural access before scheduling. Permit and zoning requirements are set by your local authority and are the buyer\'s responsibility to confirm before purchasing.' },
      ],
    },
    stats: [
      { value: '5', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['45040', '45208', '45243', '45106'],
    zoning: [
      { county: 'Hamilton County', office: 'Hamilton County Regional Planning Commission', url: 'https://www.hamiltoncountyohio.gov/business_detail_T22_R29.php' },
      { county: 'Butler County', office: 'Butler County Planning Commission', url: 'https://www.bcohio.gov/board_of_commissioners/commissioner_departments/development/planning.php' },
      { county: 'Warren County', office: 'Warren County Regional Planning Commission', url: 'https://www.warrencountyohio.gov/Planning/GenInfo/Staff/Index' },
      { county: 'Clermont County', office: 'Clermont County Planning', url: 'https://www.clermontcountyohio.gov/planning' },
    ],
    geography: {
      interstates: ['I-75', 'I-71', 'I-275'],
      features: ['Ohio River'],
    },
    areaProfile: 'The Cincinnati metro ranges from hillside city neighborhoods overlooking the Ohio River to farmland in the outer Clermont and Brown County countryside, with Northern Kentucky forming the metro\'s suburban core across the river.',
    commonUses: [
      { label: 'Logistics & air-cargo overflow storage (CVG air-cargo hub)', persona: 'businesses' },
      { label: 'New-construction jobsite storage in the Mason/West Chester growth corridor', persona: 'contractors' },
      { label: 'Farm equipment & seasonal storage in outer Clermont & Brown counties', persona: 'farmers' },
      { label: 'Manufacturing parts & tooling overflow storage', persona: 'businesses' },
    ],
    usesIntro: 'From the CVG air-cargo hub to the farmland of outer Clermont and Brown counties, here\'s how Greater Cincinnati puts a container to work.',
    cta: {
      headline: 'Ready for a Cincinnati quote?',
      body: 'Most requests in the Tri-State are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Cincinnati, OH',
      description: withPriceTail('cincinnati-shipping-containers', `Shipping containers for sale in Cincinnati, OH: ${CONDITION.label}${sized('cincinnati-shipping-containers')}, delivered to Hamilton, Clermont and Warren counties.`),
    },
    nearby: [
      { slug: 'dayton-shipping-containers', anchor: 'shipping containers for sale in Dayton' },
      { slug: 'lexington-shipping-containers', anchor: 'containers for sale in Lexington, Kentucky' },
    ],
  },
  {
    slug: 'dayton-shipping-containers',
    city: 'Dayton',
    state: 'Ohio',
    stateSlug: 'ohio',
    region: 'home',
    eyebrow: 'Dayton · Miami Valley',
    saleHeading: 'Used shipping and storage containers for sale in Dayton and the Miami Valley',
    lede: 'From the tech hubs near Wright-Patterson to the manufacturing floors of the Miami Valley, we provide the steel-clad storage that keeps Dayton moving.',
    delivery: {
      headline: 'Montgomery, Greene, & Miami',
      body: 'Delivered via I-75, I-70, and I-675 to the Miami Valley. Whether you\'re near Wright-Patterson AFB or have a farm out in Miami County, we plan placement and can scout tight or soft sites before scheduling.',
      counties: ['Montgomery County', 'Greene County', 'Miami County', 'Clark County', 'Preble County'],
    },
    map: {
      bbox: '-84.392,39.559,-83.992,39.959',
      marker: '39.7589,-84.1916',
      title: 'Dayton, OH delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Dayton',
      intro: 'The "Birthplace of Aviation" knows the value of good engineering. Our containers are Wind & Water Tight: storage-ready steel that keeps out rain, wind, snow and pests, with the durability Dayton\'s manufacturing sector expects.',
      features: [
        { title: 'Manufacturing Storage', body: 'Dayton\'s industrial heritage means businesses often need quick, secure overflow storage. Our units are perfect for parts, tools, and inventory protection.' },
        { title: 'Wright-Patt Proximity', body: 'Contractors working near the base often need storage they can lock and leave for the length of a job. A used Wind & Water Tight container on your own lot does that without a monthly rental bill. We plan placement and can scout tight or soft sites before scheduling.' },
        { title: 'Miami Valley Expertise', body: 'From Beavercreek to Tipp City, we plan placement and can scout tight or soft sites before scheduling your container delivery.' },
      ],
    },
    stats: [
      { value: '5', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['45402', '45324', '45373', '45371', '45320'],
    zoning: [
      { county: 'Montgomery County', office: 'Montgomery County Planning Commission', url: 'https://www.selectmcohio.com/planning' },
      { county: 'Greene County', office: 'Greene County Regional Planning & Coordinating Commission', url: 'https://www.greenecountyohio.gov/301/Regional-Planning' },
      { county: 'Miami County', office: 'Miami County Planning & Zoning Department', url: 'https://www.miamicountyohio.gov/planning-zoning/' },
      { county: 'Clark County', office: 'Clark County Planning Commission', url: 'https://www.clarkcountyohio.gov/297/Clark-County-Planning-Commission' },
      { county: 'Preble County', office: 'Preble County Office of Land Use Management', url: 'https://www.prebco.org/167/Planning-Zoning' },
    ],
    geography: {
      interstates: ['I-75', 'I-70', 'I-675'],
      features: ['Great Miami River', 'Mad River'],
    },
    // Second and third sentences added 2026-12-09, wording as corrected by the independent fact check
    // (docs/fact-check-ledger.md, locations-city-pages-for-sale, rows D1 to D3). Keep "describes itself
    // as" and add no headcount: the base's own pages disagree on it.
    areaProfile: 'The city of Dayton itself is almost entirely urban, while Preble County to the west remains overwhelmingly rural farmland, a sharp density gradient across the same Miami Valley region. Wright-Patterson Air Force Base, northeast of Dayton, describes itself as the largest single-site employer in Ohio, and a lot of the contractor and supplier work around it needs secure storage on site. I-75 and I-70 cross just north of Dayton, near Vandalia, so most deliveries into the Miami Valley run on one of those two roads before the last few miles of county road.',
    commonUses: [
      { label: 'Aerospace & defense contractor equipment storage (Wright-Patterson AFB corridor)', persona: 'businesses' },
      { label: 'Farm equipment & grain-adjacent storage in Preble & Miami counties', persona: 'farmers' },
      { label: 'New-construction jobsite storage in growing suburbs like Beavercreek', persona: 'contractors' },
      { label: 'Manufacturing parts & tooling overflow storage', persona: 'businesses' },
    ],
    usesIntro: 'From the Wright-Patterson AFB corridor to the farmland of Preble County, here\'s how the Miami Valley puts a container to work.',
    cta: {
      headline: 'Ready for a Dayton quote?',
      body: 'Most requests in the Miami Valley are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Dayton, OH',
      description: withPriceTail('dayton-shipping-containers', `Shipping containers for sale in Dayton, OH: ${CONDITION.label}${sized('dayton-shipping-containers')}, delivered to Montgomery, Greene and Miami counties.`),
    },
    nearby: [
      { slug: 'cincinnati-shipping-containers', anchor: 'Cincinnati shipping containers' },
      { slug: 'columbus-shipping-containers', anchor: 'storage containers for sale in Columbus' },
    ],
  },
  {
    slug: 'columbus-shipping-containers',
    city: 'Columbus',
    state: 'Ohio',
    stateSlug: 'ohio',
    region: 'home',
    eyebrow: 'Columbus · Central Ohio',
    saleHeading: 'Used shipping and storage containers for sale across Central Ohio',
    lede: 'From the freight corridors around Rickenbacker to the grain country of Madison and Union counties, we deliver steel-clad protection across central Ohio. No middleman, no call centers, just local expertise.',
    delivery: {
      headline: 'Franklin, Delaware, & Licking',
      body: 'Delivered via I-70, I-71, and the I-270 outerbelt across central Ohio. Whether it\'s a tight driveway in Upper Arlington or a field outside Circleville, we plan placement and can scout tight or soft sites before scheduling.',
      counties: ['Franklin County', 'Delaware County', 'Licking County', 'Fairfield County', 'Pickaway County', 'Madison County', 'Union County'],
    },
    map: {
      bbox: '-83.199,39.761,-82.799,40.161',
      marker: '39.9612,-82.9988',
      title: 'Columbus, OH delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Columbus',
      intro: 'Central Ohio moves freight for a living (the airport authority puts nearly half the U.S. population inside a one-day truck drive of Rickenbacker), and the boxes riding those trucks are the same boxes we sell. We\'re a family-owned operation stocking one honest grade: Wind & Water Tight steel, delivered where you need it.',
      features: [
        { title: 'Logistics-Corridor Storage', body: 'Rickenbacker\'s air-freight operation and the Norfolk Southern intermodal terminal next to it anchor a warehousing belt south of the city. A container on your own lot adds secure overflow capacity without signing another lease.' },
        { title: 'Farm & Field Access', body: 'Madison, Union, Pickaway, and Fairfield counties are working farm country. We plan for soft ground and long lane approaches before scheduling, not on delivery day.' },
        { title: 'Local Delivery Knowledge', body: 'From a Clintonville driveway to acreage outside London, we plan delivery routes for tight or rural access before scheduling. Permit and zoning requirements are set by your local authority (inside city limits that\'s Columbus Building & Zoning Services, out in the townships it\'s the county or township office) and are the buyer\'s responsibility to confirm before purchasing.' },
      ],
    },
    stats: [
      { value: '7', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['43215', '43015', '43055', '43130', '43113', '43140', '43040'],
    zoning: [
      { county: 'Franklin County (City of Columbus)', office: 'City of Columbus Department of Building & Zoning Services', url: 'https://www.columbus.gov/Business-Development/Building-Zoning-Services/Zoning' },
      { county: 'Franklin County (townships)', office: 'Franklin County Economic Development & Planning Department, Zoning Division', url: 'https://www.franklincountyohio.gov/Business-Development/Development-Planning/Planning-Zoning/Zoning' },
      { county: 'Delaware County', office: 'Delaware County Regional Planning Commission', url: 'https://regionalplanning.co.delaware.oh.us/' },
      { county: 'Licking County', office: 'Licking County Planning Commission', url: 'https://lickingcounty.gov/depts/planning/planning/default.htm' },
      { county: 'Fairfield County', office: 'Fairfield County Regional Planning Commission', url: 'https://www.co.fairfield.oh.us/rpc/' },
      { county: 'Pickaway County', office: 'Pickaway County Development & Planning', url: 'https://pickawaycountyohio.gov/offices/planning/index.html' },
      { county: 'Madison County', office: 'Madison County Building & Zoning Department', url: 'https://madison.oh.gov/departments/building_%26_zoning/index.php' },
      { county: 'Union County', office: 'Union County Building Department (township zoning inspectors administer zoning in unincorporated areas)', url: 'https://www.unioncountyohio.gov/building-regulation-1' },
    ],
    geography: {
      interstates: ['I-70', 'I-71', 'I-270', 'I-670'],
      features: ['Scioto River', 'Olentangy River'],
    },
    areaProfile: 'Columbus is Ohio\'s state capital and home to Ohio State\'s main campus, so a steady share of the metro\'s storage demand comes from state and university institutions and the student turnover that comes with them. South of the city, Rickenbacker International Airport (a freight-focused airport whose operator calls it a logistics hub and the home base of major air-freight carriers) sits adjacent to the Norfolk Southern Rickenbacker Intermodal Terminal, and the airport authority describes the site as within a one-day truck drive of nearly half the U.S. population. Push past the outerbelt and the metro turns into working farmland: Madison, Union, Pickaway, and Fairfield counties are row-crop and livestock country.',
    commonUses: [
      { label: 'Logistics & distribution overflow storage around the Rickenbacker air-cargo and intermodal corridor', persona: 'businesses' },
      { label: 'Jobsite tool & material storage on the metro\'s big build-outs, from the New Albany corridor in Licking County to Marysville', persona: 'contractors' },
      { label: 'Farm equipment, seed & seasonal storage in the Madison, Union, Pickaway & Fairfield county grain country', persona: 'farmers' },
      { label: 'Renovation & moving storage on suburban driveways and acreage in Delaware, Fairfield & Licking counties', persona: 'homeowners' },
    ],
    usesIntro: 'From the freight yards around Rickenbacker to the grain country of Madison and Union counties, here\'s how central Ohio puts a container to work.',
    cta: {
      headline: 'Ready for a Columbus quote?',
      body: 'Most requests in central Ohio are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Columbus, OH',
      description: withPriceTail('columbus-shipping-containers', `Shipping containers for sale in Columbus, OH: ${CONDITION.label}${sized('columbus-shipping-containers')}, delivered to Franklin, Delaware and Licking counties.`),
    },
    nearby: [
      { slug: 'dayton-shipping-containers', anchor: 'used containers in Dayton' },
      { slug: 'huntington-shipping-containers', anchor: 'shipping containers for sale in Huntington' },
    ],
  },
  {
    slug: 'indianapolis-shipping-containers',
    city: 'Indianapolis',
    state: 'Indiana',
    stateSlug: 'indiana',
    region: 'home',
    eyebrow: 'Indianapolis · Crossroads',
    saleHeading: 'Used shipping and storage containers for sale in Indianapolis',
    lede: 'From the tech corridors of Fishers to the industrial hubs of Marion County, we deliver steel-clad protection to the Crossroads of America.',
    delivery: {
      headline: 'Marion, Hamilton, & Hendricks',
      body: 'Indianapolis is in our home delivery region, and the delivered price depends on the distance from the depot to your site. Whether it\'s a tight site in Carmel or a logistics facility near the airport, we plan placement and can scout tight or soft sites before scheduling.',
      counties: ['Marion County', 'Hamilton County', 'Hendricks County', 'Johnson County', 'Hancock County'],
    },
    map: {
      bbox: '-86.358,39.568,-85.958,39.968',
      marker: '39.7684,-86.1581',
      title: 'Indianapolis, IN delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Indianapolis',
      intro: 'Indianapolis is a major logistics hub. We match that standard with high-quality, Wind & Water Tight containers that meet the demands of Indiana\'s business and agricultural sectors.',
      features: [
        { title: 'Crossroads Logistics',  body: 'We understand that Indy is where America\'s freight moves. Our containers provide the secure, mobile storage needed to keep your operations flexible and protected.' },
        { title: 'Hamilton County Growth', body: 'With rapid development in Fishers, Carmel, and Noblesville, we provide quick-deployment storage solutions for construction, retail, and homeowners.' },
        { title: 'Hoosier Reliability',   body: 'We\'re a family-owned operation that values the same hard work and transparency that defines Indiana. No brokers, no hidden fees, just local service.' },
      ],
    },
    stats: [
      { value: '5', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['46201', '46220', '46038', '46032', '46060'],
    zoning: [
      { county: 'Marion County', office: 'Indianapolis Department of Metropolitan Development, Division of Planning', url: 'https://www.indy.gov/agency/department-of-metropolitan-development' },
      { county: 'Hamilton County', office: 'Hamilton County Plan Commission', url: 'https://www.hamiltoncounty.in.gov/818/Plan-Commission' },
      { county: 'Hendricks County', office: 'Hendricks County Planning & Building Department', url: 'https://www.co.hendricks.in.us/department/index.php?structureid=18' },
      { county: 'Johnson County', office: 'Johnson County Department of Planning and Zoning', url: 'https://johnsoncounty.in.gov/department/index.php?structureid=41' },
      { county: 'Hancock County', office: 'Hancock County Planning & Building Department', url: 'https://hancockcoingov.org/hancock-county-government-departments/hancock-county-indiana-planning-building-department' },
    ],
    geography: {
      interstates: ['I-65', 'I-69', 'I-70', 'I-74', 'I-465'],
      features: ['White River'],
    },
    areaProfile: 'Marion County\'s fully built-out urban core gives way within a short drive to Hendricks and Hancock counties, where low rolling farmland and fast-growing suburbs meet along the same interstate corridors.',
    commonUses: [
      { label: 'Freight & logistics overflow storage at the I-65/I-70/I-74 crossroads', persona: 'businesses' },
      { label: 'New-construction jobsite storage in fast-growing Hamilton County suburbs', persona: 'contractors' },
      { label: 'Farm equipment & seasonal storage in Hendricks & Hancock County farmland', persona: 'farmers' },
      { label: 'Event & vendor support storage around Indianapolis Motor Speedway race weekends', persona: 'businesses' },
    ],
    usesIntro: 'From the freight crossroads of I-65 and I-70 to the farmland of Hendricks and Hancock counties, here\'s how Indianapolis puts a container to work.',
    cta: {
      headline: 'Ready for an Indy quote?',
      body: 'Most requests in Central Indiana are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Indianapolis, IN',
      description: withPriceTail('indianapolis-shipping-containers', `Shipping containers for sale in Indianapolis, IN: ${CONDITION.label}${sized('indianapolis-shipping-containers')}, delivered to Marion, Hamilton and Hendricks counties.`),
    },
    nearby: [
      { slug: 'cincinnati-shipping-containers', anchor: 'containers for sale in Cincinnati' },
      { slug: 'louisville-shipping-containers', anchor: 'Louisville shipping containers' },
    ],
  },
  {
    slug: 'louisville-shipping-containers',
    city: 'Louisville',
    state: 'Kentucky',
    stateSlug: 'kentucky',
    region: 'home',
    eyebrow: 'Louisville · Derby City',
    saleHeading: 'Used shipping and storage containers for sale in Louisville',
    lede: 'From the historic riverfront to the sprawling horse farms of Oldham County, we deliver steel-clad protection to the gateway of the South.',
    delivery: {
      headline: 'Jefferson, Oldham, & Bullitt',
      body: 'Louisville is in our home delivery region, and the delivered price depends on the distance from the depot to your site. Whether it\'s a tight street in the Highlands or a wide-open farm in Bullitt County, we plan placement and can scout tight or soft sites before scheduling.',
      counties: ['Jefferson County', 'Oldham County', 'Bullitt County', 'Shelby County', 'Spencer County'],
    },
    map: {
      bbox: '-85.959,38.053,-85.559,38.453',
      marker: '38.2527,-85.7585',
      title: 'Louisville, KY delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Louisville',
      intro: 'Louisville blends industrial power with agricultural tradition. Our containers serve both worlds, providing the durable, weather-tight storage needed for bourbon barrels, farm equipment, and more.',
      features: [
        { title: 'River City Durability',   body: 'With our proximity to the Ohio River, we know the importance of moisture-resistant storage. Our containers are wind and water tight, ensuring your inventory stays dry year-round.' },
        { title: 'Horse Farm Solutions',    body: 'From Oldham to Shelby County, we provide secure tack rooms, hay storage, and equipment protection that fits seamlessly into the rural landscape.' },
        { title: 'Bourbon Country Storage', body: 'Scalable, secure storage suited to inventory, barrels, and specialized equipment. These are common needs across Louisville\'s distillery and business corridor.' },
      ],
    },
    stats: [
      { value: '5', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['40202', '40204', '40205', '40206', '40031'],
    zoning: [
      { county: 'Jefferson County', office: 'Louisville Metro Office of Planning & Design', url: 'https://louisvilleky.gov/government/office-planning' },
      { county: 'Oldham County', office: 'Oldham County Planning & Development Services', url: 'https://www.oldhamcountyky.gov/planningdevelopment' },
      { county: 'Bullitt County', office: 'Bullitt County Planning and Zoning', url: 'https://bullittky.com/?page_id=692' },
      { county: 'Shelby County', office: 'Shelby County Planning & Zoning Department', url: 'https://shelbycounty.ky.gov/departments/Pages/planning-and-zoning.aspx' },
      { county: 'Spencer County', office: 'Spencer County-Taylorsville Joint Planning & Zoning Commission', url: 'https://www.spencercountyky.gov/services/planning_zoning/index.php' },
    ],
    geography: {
      interstates: ['I-64', 'I-65', 'I-71', 'I-264', 'I-265'],
      features: ['Ohio River'],
    },
    areaProfile: 'Louisville\'s urban core stretches along the Ohio River, while Oldham and Shelby counties to the east remain rural horse-farm country long favored for large suburban and rural estates.',
    commonUses: [
      { label: 'Bourbon-barrel & distillery overflow storage', persona: 'businesses' },
      { label: 'Horse-farm tack & hay storage', persona: 'farmers' },
      { label: 'Air-cargo & logistics overflow storage (UPS Worldport hub)', persona: 'businesses' },
      { label: 'New-home construction jobsite storage in Bullitt & Spencer counties', persona: 'contractors' },
    ],
    usesIntro: 'Between the distilleries downtown and the horse farms in Oldham County, here\'s how Louisville puts a container to work.',
    cta: {
      headline: 'Ready for a Louisville quote?',
      body: 'Most requests in Kentuckiana are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Louisville, KY',
      description: withPriceTail('louisville-shipping-containers', `Shipping containers for sale in Louisville, KY: ${CONDITION.label}${sized('louisville-shipping-containers')}, delivered to Jefferson, Oldham and Bullitt counties.`),
    },
    nearby: [
      { slug: 'lexington-shipping-containers', anchor: 'shipping containers for sale in Lexington' },
      { slug: 'indianapolis-shipping-containers', anchor: 'used shipping containers in Indianapolis' },
    ],
  },
  {
    slug: 'lexington-shipping-containers',
    city: 'Lexington',
    state: 'Kentucky',
    stateSlug: 'kentucky',
    region: 'home',
    eyebrow: 'Lexington · Inner Bluegrass',
    saleHeading: 'Used shipping and storage containers for sale across the Bluegrass',
    lede: 'From the limestone horse country of Woodford and Bourbon counties to the plants along I-75 in Scott County, we deliver steel-clad protection across the Inner Bluegrass. No middleman, no call centers, just local expertise.',
    delivery: {
      headline: 'Fayette, Jessamine, & Scott',
      body: 'Delivered via I-64, I-75 and New Circle Road across central Kentucky. Whether it\'s a tight driveway inside New Circle or a paddock gate on a farm lane outside Paris, we plan placement and can scout tight or soft sites before scheduling.',
      counties: ['Fayette County', 'Jessamine County', 'Scott County', 'Woodford County', 'Clark County', 'Bourbon County'],
    },
    map: {
      bbox: '-84.704,37.841,-84.304,38.241',
      marker: '38.0406,-84.5037',
      title: 'Lexington, KY delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Lexington',
      intro: 'The Inner Bluegrass is farm country with a manufacturing spine running through it, and both halves need storage that doesn\'t come with a monthly bill. We\'re a family-owned operation stocking one honest grade: Wind & Water Tight steel, delivered where you need it.',
      features: [
        { title: 'Farm & Paddock Access', body: 'The Kentucky Geological Survey lists Lexington, Versailles, Paris, Winchester, Georgetown and Nicholasville as cities sitting on karst, and that limestone ground is why the horse farms are here. We plan for soft spots, long farm lanes and gate widths before scheduling, not on delivery day.' },
        { title: 'Manufacturing & Distribution Overflow', body: 'Scott County runs on the Georgetown assembly plant Toyota calls its largest vehicle factory in the world, and the supplier network around it fills a lot of leased square footage. A container on your own lot adds secure overflow capacity without signing another lease.' },
        { title: 'From Chevy Chase to Midway', body: 'From a Chevy Chase driveway to a farm lane outside Midway, we plan delivery routes for tight or rural access before scheduling. Permit and zoning requirements are set by your local authority, which in Lexington is the Division of Planning and in the surrounding counties is the joint city-county planning office, and they are the buyer\'s responsibility to confirm before purchasing.' },
      ],
    },
    stats: [
      { value: '6', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['40507', '40356', '40324', '40383', '40391', '40361'],
    zoning: [
      { county: 'Fayette County', office: 'Lexington-Fayette Urban County Government Division of Planning', url: 'https://www.lexingtonky.gov/government/departments-programs/planning-preservation/planning' },
      { county: 'Jessamine County', office: 'Jessamine County / City of Wilmore Joint Planning & Zoning', url: 'https://jessamineky.gov/jc-department/planning-zoning/' },
      { county: 'Scott County', office: 'Georgetown-Scott County Planning Commission', url: 'https://www.gscplanning.com/' },
      { county: 'Woodford County', office: 'Versailles-Midway-Woodford County Planning Commission', url: 'https://www.woodfordcountyky.gov/166/Planning-Commission' },
      { county: 'Clark County', office: 'Winchester/Clark County Planning & Community Development', url: 'https://www.winchesterky.com/478/Planning-Community-Development' },
      { county: 'Bourbon County', office: 'Bourbon County Joint Planning Commission', url: 'https://www.bourboncountyplanning.com/' },
    ],
    geography: {
      interstates: ['I-64', 'I-75'],
      features: ['Kentucky River', 'Elkhorn Creek'],
    },
    areaProfile: 'Lexington sits at the center of the Inner Bluegrass, and the Kentucky Geological Survey lists Lexington, Georgetown, Winchester, Paris, Versailles and Nicholasville as cities built on karst, the limestone ground it credits for the region\'s horse-farm scenery. Fayette County protects that farmland through what the city calls Kentucky\'s first local-government agricultural conservation easement program, with 314 farms and close to 33,529 acres under easement, so the working-farm belt around the city isn\'t going anywhere. Just north in Scott County, Georgetown holds the assembly plant Toyota calls its largest vehicle factory in the world, and I-64 and I-75 run together past the top of the city.',
    commonUses: [
      { label: 'Manufacturing & supplier overflow storage along the I-75 corridor in Scott County', persona: 'businesses' },
      { label: 'Jobsite tool & material storage on the build-outs inside the Fayette urban service area and across Jessamine County', persona: 'contractors' },
      { label: 'Hay, feed, tack & equipment storage on the horse and cattle farms of Woodford, Bourbon & Clark counties', persona: 'farmers' },
      { label: 'Renovation & moving storage on suburban driveways and small acreage in Jessamine, Scott & Clark counties', persona: 'homeowners' },
    ],
    usesIntro: 'From the assembly-plant corridor in Scott County to the horse farms of Woodford and Bourbon, here\'s how the Bluegrass puts a container to work.',
    cta: {
      headline: 'Ready for a Lexington quote?',
      body: 'Most requests in the Bluegrass are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Lexington, KY',
      description: withPriceTail('lexington-shipping-containers', `Shipping containers for sale in Lexington, KY: ${CONDITION.label}${sized('lexington-shipping-containers')}, delivered to Fayette, Jessamine and Scott counties.`),
    },
    nearby: [
      { slug: 'louisville-shipping-containers', anchor: 'containers for sale in Louisville' },
      { slug: 'cincinnati-shipping-containers', anchor: 'Cincinnati, Ohio containers' },
      { slug: 'huntington-shipping-containers', anchor: 'Huntington, West Virginia shipping containers' },
    ],
  },
  {
    slug: 'huntington-shipping-containers',
    city: 'Huntington',
    state: 'West Virginia',
    stateSlug: 'west-virginia',
    region: 'home',
    eyebrow: 'Huntington · Western WV',
    saleHeading: 'Used shipping and storage containers for sale across the tri-state, from Huntington to Ashland and Ironton',
    lede: 'From the barge terminals along the Ohio River to the hill farms of Wayne and Lincoln counties, we deliver steel-clad protection across western West Virginia and the tri-state. No middleman, no call centers, just local expertise.',
    delivery: {
      headline: 'Cabell, Wayne, & Putnam',
      body: 'Delivered via I-64 and the US 52 and US 60 river corridors across the tri-state. Whether it\'s a narrow bottomland lot in Barboursville or a hillside farm outside Hamlin, we plan placement and can scout tight or soft sites before scheduling.',
      counties: ['Cabell County', 'Wayne County', 'Putnam County', 'Lincoln County', 'Lawrence County (OH)', 'Boyd County (KY)', 'Greenup County (KY)'],
    },
    map: {
      bbox: '-82.645,38.219,-82.245,38.619',
      marker: '38.4192,-82.4452',
      title: 'Huntington, WV delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Huntington',
      intro: 'The Ohio River works for a living here. Army Corps waterborne-commerce figures ranked the Huntington tri-state port area the nation\'s busiest inland port in 2019, and the steel boxes riding those same corridors are what we sell. We\'re a family-owned operation stocking one honest grade: Wind & Water Tight steel, delivered where you need it.',
      features: [
        { title: 'River & Rail Corridor Storage', body: 'Coal, gasoline, fuel oil and limestone move through eighteen freight docks along this stretch of the Ohio, and both CSX and Norfolk Southern serve the corridor. A container on your own lot adds secure overflow capacity without signing another lease.' },
        { title: 'Hill-Country Site Planning', body: 'Wayne and Lincoln counties are dissected plateau country, and a lot of the buildable ground is a shelf between a creek and a hillside. We plan for soft ground, tight turns and long lane approaches before scheduling, not on delivery day.' },
        { title: 'Bottomland and Hillside Lots', body: 'From a Huntington side street to acreage outside Wayne, we plan delivery routes for tight or rural access before scheduling. Permit and zoning requirements are set by your local authority, which inside city limits is the Huntington Planning & Zoning office and outside it is the county permit office, and they are the buyer\'s responsibility to confirm before purchasing.' },
      ],
    },
    stats: [
      { value: '7', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['25701', '25570', '25213', '25523', '45638', '41101', '41144'],
    zoning: [
      { county: 'Cabell County (City of Huntington)', office: 'City of Huntington Planning & Zoning', url: 'https://www.cityofhuntington.com/city-government/city-departments/planning-zoning/' },
      { county: 'Cabell County (outside city limits)', office: 'Cabell County Commission, Planning & Permits Administrator', url: 'https://www.cabellcounty.org/government/county_commission/permits.php' },
      { county: 'Wayne County', office: 'Wayne County Building Permit Officer & Floodplain Coordinator', url: 'https://waynecountywv.org/buildingpermits.php' },
      { county: 'Putnam County', office: 'Putnam County Office of Planning & Infrastructure', url: 'https://putnamcountywv.gov/planning-and-infrastructure/' },
      { county: 'Lincoln County', office: 'Lincoln County Commission, county building permit contact', url: 'https://lincolncountywv.org/commission' },
      { county: 'Lawrence County (OH)', office: 'Lawrence County Planning Commission (township zoning inspectors administer zoning in unincorporated areas)', url: 'https://www.lawrenceswcd.com/planning-commission.html' },
      { county: 'Boyd County (KY)', office: 'Boyd County Code Enforcement, FEMA Projects & Permitting', url: 'https://boydcountyky.gov/201/Code-Enforcement-FEMA-Projects-Permittin' },
      { county: 'Greenup County (KY)', office: 'Greenup County Joint Planning Commission', url: 'https://www.greenupcountyky.gov/joint-planning-commission' },
    ],
    geography: {
      interstates: ['I-64'],
      features: ['Ohio River', 'Big Sandy River', 'Kanawha River'],
    },
    areaProfile: 'Huntington sits where the Ohio River bends between West Virginia, Ohio and Kentucky, and the river is the local economy. Ohio DOT\'s port profile puts 29.8 million short tons through the Huntington tri-state port area in 2022, mostly coal, gasoline, fuel oil and limestone, moving across eighteen freight docks spread over a hundred miles of the Ohio plus the lower Big Sandy and ninety miles of the Kanawha. Army Corps waterborne-commerce figures ranked it the nation\'s busiest inland port in 2019. Marshall University anchors the city itself, and I-64 is the only interstate in the market, so the rest of the run happens on US 52, US 60 and the county roads through Wayne and Lincoln hill country.',
    commonUses: [
      { label: 'River terminal & barge-corridor cargo and equipment overflow storage', persona: 'businesses' },
      { label: 'Jobsite tool & material storage on tight river-bottom and hillside lots across Cabell & Wayne counties', persona: 'contractors' },
      { label: 'Hay, feed & equipment storage on the hill farms of Wayne, Lincoln & outer Putnam counties', persona: 'farmers' },
      { label: 'Renovation & moving storage on driveways and hillside lots around Huntington, Barboursville & Teays Valley', persona: 'homeowners' },
    ],
    usesIntro: 'From the barge docks along the Ohio to the hill farms of Wayne and Lincoln counties, here\'s how the tri-state puts a container to work.',
    cta: {
      headline: 'Ready for a Huntington quote?',
      body: 'Most requests in western West Virginia are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Huntington, WV',
      description: withPriceTail('huntington-shipping-containers', `Shipping containers for sale in Huntington, WV: ${CONDITION.label}${sized('huntington-shipping-containers')}, delivered to Cabell, Wayne and Putnam counties.`),
    },
    nearby: [
      { slug: 'lexington-shipping-containers', anchor: 'used containers in Lexington' },
      { slug: 'columbus-shipping-containers', anchor: 'shipping containers for sale in Columbus' },
    ],
  },

  // ── Depot cities (fulfilled via supplier-network depots; bridge copy renders at template level) ──
  // Ground truth: .outputs/research/locations/2026-07-31-{city}.md (verified 2026-07-31).

  {
    slug: 'cleveland-shipping-containers',
    city: 'Cleveland',
    state: 'Ohio',
    stateSlug: 'ohio',
    region: 'depot',
    eyebrow: 'Cleveland · Northeast Ohio',
    saleHeading: 'Used shipping and storage containers for sale in Cleveland and Northeast Ohio',
    lede: 'From the container docks on the lakefront to the farm townships of Medina and Geauga counties, we deliver steel-clad protection across Northeast Ohio.',
    delivery: {
      headline: 'Cuyahoga, Lorain, & Lake',
      body: 'Delivered from a depot serving Northeast Ohio via I-90, I-71, and I-77. Whether it\'s an industrial lot in the Flats or acreage out in Geauga County, we plan placement and can scout tight or soft sites before scheduling, and east-side lake-effect winters get factored into the schedule, not discovered on delivery day.',
      counties: ['Cuyahoga County', 'Lorain County', 'Lake County', 'Medina County', 'Geauga County'],
    },
    map: {
      bbox: '-81.894,41.299,-81.494,41.699',
      marker: '41.4993,-81.6944',
      title: 'Cleveland, OH delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Cleveland',
      intro: 'Cleveland is a working port town: containers move through the lakefront docks, and steel still rolls along the Cuyahoga. We speak that language: honest, Wind & Water Tight steel, graded one way and delivered where you need it.',
      features: [
        { title: 'Port-Corridor Storage', body: 'The Port of Cleveland is the Great Lakes\' container gateway, and warehousing demand around it is real. A container gives lakefront and Flats-corridor businesses secure cargo and equipment overflow on their own lot.' },
        { title: 'Snow-Belt Ready', body: 'Lake and Geauga counties sit in Northeast Ohio\'s lake-effect snow belt. Wind & Water Tight steel keeps equipment and inventory dry through the winters this region actually gets.' },
        { title: 'Local Delivery Knowledge', body: 'From Cuyahoga to Geauga County, we plan delivery routes for tight or rural access before scheduling. Permit and zoning requirements are set by your local authority and are the buyer\'s responsibility to confirm before purchasing.' },
      ],
    },
    stats: [
      { value: '5', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['44113', '44060', '44035', '44256', '44024'],
    zoning: [
      { county: 'Cuyahoga County', office: 'Cuyahoga County Planning Commission', url: 'https://www.countyplanning.us/services/community-planning/zoning-codes/' },
      { county: 'Lorain County', office: 'Lorain County Community Development Department', url: 'https://www.loraincountyohio.gov/575/Planning-and-Zoning' },
      { county: 'Lake County', office: 'Lake County Planning & Community Development', url: 'https://www.lakecountyohio.gov/planning-community-development/' },
      { county: 'Medina County', office: 'Medina County Department of Planning Services', url: 'https://www.medinaco.org/planning/' },
      { county: 'Geauga County', office: 'Geauga County Planning Commission', url: 'https://bocc.geauga.oh.gov/departments/planning-commission/' },
    ],
    geography: {
      interstates: ['I-90', 'I-71', 'I-77', 'I-480', 'I-271'],
      features: ['Lake Erie', 'Cuyahoga River'],
    },
    areaProfile: 'The Cleveland metro runs from dense lakefront neighborhoods and the industrial Flats along the Cuyahoga River (home to the Port of Cleveland and one of North America\'s major flat-rolled steel operations) out to rural townships in Medina, Geauga, and outer Lorain counties. The port is the Great Lakes\' container gateway, with a scheduled Cleveland-Europe container service, so warehousing and cargo-overflow demand is real here, and lake-effect winters keep seasonal storage in steady demand on the east side.',
    commonUses: [
      { label: 'Port & Great Lakes cargo overflow storage near the lakefront and the Flats (Port of Cleveland container gateway)', persona: 'businesses' },
      { label: 'Manufacturing parts & tooling overflow storage along the Cuyahoga River industrial corridor', persona: 'businesses' },
      { label: 'Renovation & new-build jobsite storage across the western and southern suburbs (Lorain & Medina counties)', persona: 'contractors' },
      { label: 'Farm equipment & seasonal storage in rural Medina, Geauga, and outer Lorain townships', persona: 'farmers' },
    ],
    usesIntro: 'From the container docks at the Port of Cleveland to the farm townships of Medina and Geauga counties, here\'s how Northeast Ohio puts a container to work.',
    cta: {
      headline: 'Ready for a Cleveland quote?',
      body: 'Most requests in Northeast Ohio are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Cleveland, OH',
      description: withPriceTail('cleveland-shipping-containers', `Shipping containers for sale in Cleveland, OH: ${CONDITION.label}${sized('cleveland-shipping-containers')}, delivered to Cuyahoga, Lorain and Lake counties.`),
    },
    nearby: [
      { slug: 'columbus-shipping-containers', anchor: 'Columbus, Ohio containers' },
      { slug: 'detroit-shipping-containers', anchor: 'shipping containers for sale in Detroit' },
    ],
  },
  {
    slug: 'savannah-shipping-containers',
    city: 'Savannah',
    state: 'Georgia',
    stateSlug: 'georgia',
    region: 'depot',
    eyebrow: 'Savannah · Coastal Empire',
    saleHeading: 'Used shipping and storage containers for sale in Savannah and the Coastal Empire',
    lede: 'From the container yards of Garden City to the timber and row-crop country of Effingham and Bulloch counties, we deliver steel-clad protection to the Savannah lowcountry.',
    delivery: {
      headline: 'Chatham, Effingham, & Bryan',
      body: 'Delivered from a depot in the Savannah area via I-95 and I-16. Whether it\'s a warehouse lot in Garden City or acreage outside Rincon, we plan placement and can scout tight or soft coastal sites before scheduling.',
      counties: ['Chatham County', 'Effingham County', 'Bryan County', 'Bulloch County', 'Liberty County'],
    },
    map: {
      bbox: '-81.291,31.881,-80.891,32.281',
      marker: '32.0809,-81.0912',
      title: 'Savannah, GA delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Savannah',
      intro: 'Savannah is a port town first: the Georgia Ports Authority describes Garden City Terminal as the largest single container terminal in North America, and a warehousing belt has grown up around it. We put the same steel those docks run on to work on your site.',
      features: [
        { title: 'Port-Belt Capacity', body: 'Garden City, Port Wentworth, and Pooler run on warehousing and distribution. A container on your own lot adds secure overflow capacity without signing another lease.' },
        { title: 'Lowcountry Ground Checks', body: 'Sandy soils, tidal marsh edges, and a high water table mean coastal sites can go soft after rain. We check ground conditions and placement before the truck rolls, not after.' },
        { title: 'Local Delivery Knowledge', body: 'From Chatham to Bulloch County, we plan delivery routes for tight or rural access before scheduling. Permit and zoning requirements are set by your local authority and are the buyer\'s responsibility to confirm before purchasing.' },
      ],
    },
    stats: [
      { value: '5', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['31401', '31405', '31408', '31419', '31322', '31324'],
    zoning: [
      { county: 'Chatham County', office: 'Chatham County-Savannah Metropolitan Planning Commission', url: 'https://www.thempc.org/Ordinance/Chatham' },
      { county: 'Effingham County', office: 'Effingham County Planning & Zoning (Development Services)', url: 'https://www.effinghamcounty.org/241/Planning-Zoning' },
      { county: 'Bryan County', office: 'Bryan County Community Development, Planning & Zoning', url: 'https://www.bryancountyga.gov/government/departments-h-z/planning-zoning' },
      { county: 'Bulloch County', office: 'Bulloch County Planning and Development', url: 'https://bullochcounty.net/planning-and-zoning/' },
      { county: 'Liberty County', office: 'Liberty Consolidated Planning Commission', url: 'https://thelcpc.org/zoning/' },
    ],
    geography: {
      interstates: ['I-95', 'I-16', 'I-516'],
      features: ['Savannah River', 'Coastal marshes & lowcountry terrain'],
    },
    areaProfile: 'The Savannah metro is anchored by the Port of Savannah, whose Garden City Terminal the Georgia Ports Authority describes as the largest single container terminal in North America, and by the warehousing and distribution belt that has grown up around it in Garden City, Port Wentworth, and Pooler. Beyond the port, the economy runs on aerospace manufacturing (Gulfstream), the military presence at Fort Stewart-Hunter Army Airfield, historic-district tourism, and a fast-industrializing Bryan County corridor around the Hyundai Metaplant, while Effingham and Bulloch counties stay largely agricultural.',
    commonUses: [
      { label: 'Warehouse & distribution overflow storage in the port corridor (Garden City, Port Wentworth, Pooler)', persona: 'businesses' },
      { label: 'Jobsite storage for the building boom in Pooler and the Bryan County industrial corridor', persona: 'contractors' },
      { label: 'Row-crop and timber equipment storage in Effingham and Bulloch counties', persona: 'farmers' },
      { label: 'Storm-season prep and renovation storage for lowcountry homeowners', persona: 'homeowners' },
    ],
    usesIntro: 'From the container yards of Garden City to the farmland of Effingham County, here\'s how the Savannah lowcountry puts a container to work.',
    cta: {
      headline: 'Ready for a Savannah quote?',
      body: 'Most requests in the Coastal Empire are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Savannah, GA',
      description: withPriceTail('savannah-shipping-containers', `Shipping containers for sale in Savannah, GA: ${CONDITION.label}${sized('savannah-shipping-containers')}, delivered to Chatham, Effingham and Bryan counties.`),
    },
    nearby: [
      { slug: 'charleston-shipping-containers', anchor: 'Charleston, South Carolina containers' },
    ],
  },
  {
    slug: 'charleston-shipping-containers',
    city: 'Charleston',
    state: 'South Carolina',
    stateSlug: 'south-carolina',
    region: 'depot',
    eyebrow: 'Charleston · Lowcountry',
    saleHeading: 'Used shipping and storage containers for sale in Charleston and the Lowcountry',
    lede: 'From the container terminals on the Cooper River to the growth corridor around Summerville, we deliver steel-clad protection across the South Carolina Lowcountry.',
    delivery: {
      headline: 'Charleston, Berkeley, & Dorchester',
      body: 'Delivered from a depot serving the tri-county metro via the I-26 corridor and the I-526 loop, with island and beach communities reached by bridge causeways. Low-lying Lowcountry ground is a real placement consideration (soft or flood-zone sites often want a gravel pad or blocking first), so we plan placement and can scout tight or soft sites before scheduling.',
      counties: ['Charleston County', 'Berkeley County', 'Dorchester County'],
    },
    map: {
      bbox: '-80.131,32.576,-79.731,32.976',
      marker: '32.7765,-79.9311',
      title: 'Charleston, SC delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Charleston',
      intro: 'The Charleston metro is built around its port (SC Ports ranks the Port of Charleston the 8th-largest U.S. container port), with Boeing and Volvo anchoring the industrial side. Weather-tight storage is a way of life on this coast, and that\'s the only grade we stock.',
      features: [
        { title: 'Port & Plant Corridor', body: 'From the Cooper River terminals to Boeing North Charleston and the Volvo plant in Ridgeville, the I-26 corridor runs on freight. A container puts secure overflow storage on your own site, right on the corridor.' },
        { title: 'Hurricane-Season Sense', body: 'The state\'s emergency management division publishes evacuation zones and an annual hurricane guide for this coastline. Locals here think about secure, weather-tight storage differently. Wind & Water Tight steel is built for exactly that.' },
        { title: 'Flood-Zone Placement', body: 'Much of the metro sits in mapped flood zones with a high water table, so we plan pads, blocking, and access before scheduling. Permit and zoning requirements are set by your local authority and are the buyer\'s responsibility to confirm before purchasing.' },
      ],
    },
    stats: [
      { value: '3', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['29401', '29405', '29464', '29483', '29445'],
    zoning: [
      { county: 'Charleston County', office: 'Charleston County Zoning & Planning Department', url: 'https://www.charlestoncounty.gov/departments/zoning-planning/' },
      { county: 'Berkeley County', office: 'Berkeley County Planning and Zoning Department', url: 'https://berkeleycountysc.gov/dept/planning/' },
      { county: 'Dorchester County', office: 'Dorchester County Planning & Zoning Department', url: 'https://www.dorchestercountysc.gov/business/planning-zoning' },
    ],
    geography: {
      interstates: ['I-26', 'I-526'],
      features: ['Ashley River', 'Cooper River', 'Wando River', 'Atlantic tidal marsh'],
    },
    areaProfile: 'The Charleston metro is built around the Port of Charleston (which SC Ports ranks as the 8th-largest U.S. container port), with major industrial anchors in Boeing\'s 787 Dreamliner final-assembly campus in North Charleston and the Volvo Car plant in Ridgeville, Berkeley County. Beyond the port and plants, hurricane-season preparedness is a recurring fact of life on this stretch of coast (the state\'s emergency management division publishes evacuation zones and an annual hurricane guide for the Charleston coastline), so locals here think about secure, weather-tight storage in a way inland metros don\'t have to.',
    commonUses: [
      { label: 'Port-linked freight & logistics overflow storage along the I-26 corridor', persona: 'businesses' },
      { label: 'Aerospace & automotive supplier storage near Boeing North Charleston and Volvo Ridgeville', persona: 'businesses' },
      { label: 'New-construction jobsite storage in the Summerville-Goose Creek-Moncks Corner growth corridor', persona: 'contractors' },
      { label: 'Home-renovation and hurricane-season storage for coastal and flood-zone properties', persona: 'homeowners' },
    ],
    usesIntro: 'From the container terminals on the Cooper River to the growth corridor around Summerville, here\'s how the Lowcountry puts a container to work.',
    cta: {
      headline: 'Ready for a Charleston quote?',
      body: 'Most requests in the Lowcountry are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Charleston, SC',
      description: withPriceTail('charleston-shipping-containers', `Shipping containers for sale in Charleston, SC: ${CONDITION.label}${sized('charleston-shipping-containers')}, delivered to Charleston, Berkeley and Dorchester counties.`),
    },
    nearby: [
      { slug: 'savannah-shipping-containers', anchor: 'shipping containers for sale in Savannah' },
      { slug: 'charlotte-shipping-containers', anchor: 'containers in Charlotte, North Carolina' },
    ],
  },
  {
    slug: 'norfolk-shipping-containers',
    city: 'Norfolk',
    state: 'Virginia',
    stateSlug: 'virginia',
    region: 'depot',
    eyebrow: 'Norfolk · Hampton Roads',
    saleHeading: 'Used shipping and storage containers for sale across Hampton Roads',
    lede: 'From the container cranes at Norfolk International Terminals to the peanut fields of rural Suffolk, we deliver steel-clad protection across the seven cities of Hampton Roads.',
    delivery: {
      headline: 'Norfolk, Virginia Beach, & Chesapeake',
      body: 'Delivered from a depot serving Hampton Roads. The harbor splits the metro: reaching the Peninsula means the I-64 or I-664 bridge-tunnels, and the Elizabeth River tunnels between Norfolk and Portsmouth are tolled, so we plan routing before delivery day and can scout soft, sandy Tidewater sites before scheduling.',
      counties: ['City of Norfolk', 'City of Virginia Beach', 'City of Chesapeake', 'City of Portsmouth', 'City of Suffolk', 'City of Newport News', 'City of Hampton'],
    },
    map: {
      bbox: '-76.486,36.651,-76.086,37.051',
      marker: '36.8508,-76.2859',
      title: 'Norfolk, VA delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Norfolk',
      intro: 'Hampton Roads is organized around its harbor: the Port of Virginia\'s container terminals, the world\'s largest naval station, and Virginia\'s largest industrial employer at Newport News Shipbuilding across the water. Storage here has to handle salt air and storm season; Wind & Water Tight steel does.',
      features: [
        { title: 'Harbor-Smart Routing', body: 'Seven cities with a harbor in the middle. Peninsula deliveries run the I-64 or I-664 bridge-tunnels, and the Elizabeth River tunnels are tolled. We plan the route before delivery day, not during it.' },
        { title: 'Tidewater Ground Prep', body: 'Flat, low-lying coastal plain means soft, sandy, high-water-table ground is a real placement consideration. A gravel pad or railroad-tie footing earns its keep here, and we\'ll talk it through before scheduling.' },
        { title: 'City-by-City Zoning', body: 'Hampton Roads runs on Virginia\'s independent-city system: each city\'s own planning department administers zoning. Permit and zoning requirements are set by your local authority and are the buyer\'s responsibility to confirm before purchasing.' },
      ],
    },
    stats: [
      { value: '7', label: 'Cities served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['23510', '23502', '23518', '23320', '23454', '23435'],
    zoning: [
      { county: 'City of Norfolk', office: 'City of Norfolk Zoning (Department of City Planning)', url: 'https://www.norfolk.gov/1088/Zoning' },
      { county: 'City of Virginia Beach', office: 'Virginia Beach Planning & Community Development, Zoning', url: 'https://planning.virginiabeach.gov/zoning' },
      { county: 'City of Chesapeake', office: 'City of Chesapeake Zoning Administration', url: 'https://www.cityofchesapeake.net/645/Zoning-Administration' },
      { county: 'City of Portsmouth', office: 'City of Portsmouth Planning Department, Zoning', url: 'https://www.portsmouthva.gov/482/Zoning' },
      { county: 'City of Suffolk', office: 'City of Suffolk Zoning Administration (Planning & Community Development)', url: 'https://www.suffolkva.us/497/Zoning-Administration' },
      { county: 'City of Newport News', office: 'City of Newport News Zoning Division (Planning Department)', url: 'https://www.nnva.gov/2932/Zoning-Division' },
      { county: 'City of Hampton', office: 'City of Hampton Planning & Zoning Administration (Community Development)', url: 'https://www.hampton.gov/258/Planning-Zoning-Administration' },
    ],
    geography: {
      interstates: ['I-64', 'I-264', 'I-464', 'I-564', 'I-664'],
      features: ['Chesapeake Bay', 'Elizabeth River', 'James River', 'Hampton Roads harbor'],
    },
    areaProfile: 'Hampton Roads is a seven-city coastal metro organized around its harbor: the Port of Virginia moves containers through Norfolk International Terminals (the port\'s largest terminal) and Virginia International Gateway, Naval Station Norfolk is the world\'s largest naval station, and Newport News Shipbuilding across the water is Virginia\'s largest industrial employer. Away from the waterfront the metro turns genuinely rural: Suffolk and western Chesapeake are peanut-and-row-crop country, a legacy dating to Planters setting up in Suffolk in 1912.',
    commonUses: [
      { label: 'Port drayage & import/export overflow storage near Norfolk International Terminals & Virginia International Gateway', persona: 'businesses' },
      { label: 'Jobsite storage for base- and shipyard-corridor construction work across the seven cities', persona: 'contractors' },
      { label: 'Farm equipment & peanut-country storage in rural Suffolk & western Chesapeake', persona: 'farmers' },
      { label: 'Household storage through PCS military moves & home renovations', persona: 'homeowners' },
    ],
    usesIntro: 'From the container cranes at Norfolk International Terminals to the peanut fields of rural Suffolk, here\'s how Hampton Roads puts a container to work.',
    cta: {
      headline: 'Ready for a Norfolk quote?',
      body: 'Most requests in Hampton Roads are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Norfolk, VA',
      description: withPriceTail('norfolk-shipping-containers', `Shipping containers for sale in Norfolk, VA: ${CONDITION.label}${sized('norfolk-shipping-containers')}, delivered to Norfolk, Virginia Beach and Chesapeake.`),
    },
  },
  {
    slug: 'houston-shipping-containers',
    city: 'Houston',
    state: 'Texas',
    stateSlug: 'texas',
    region: 'depot',
    eyebrow: 'Houston · Gulf Coast',
    saleHeading: 'Used shipping and storage containers for sale in Houston',
    lede: 'From the Ship Channel docks to the master-planned suburbs of Katy and The Woodlands, we deliver steel-clad protection across Greater Houston.',
    delivery: {
      headline: 'Harris, Fort Bend, & Montgomery',
      body: 'Delivered from a depot serving Greater Houston via I-10, I-45, I-69, and the I-610 loop. Clay-heavy Gulf Coast soils drain slowly and much of the metro sits in or near mapped floodplains, so we plan placement on firm, elevated ground and can scout tight or soft sites before scheduling.',
      counties: ['Harris County', 'Fort Bend County', 'Montgomery County', 'Brazoria County', 'Galveston County'],
    },
    map: {
      bbox: '-95.570,29.560,-95.170,29.960',
      marker: '29.7604,-95.3698',
      title: 'Houston, TX delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Houston',
      intro: 'Houston is the center of the U.S. energy industry, and the Ship Channel complex is the nation\'s largest port by waterborne tonnage. Big freight and big weather: our Wind & Water Tight containers are built for both.',
      features: [
        { title: 'Ship Channel Capacity', body: 'The port and petrochemical corridor east of downtown runs around the clock. A container on your own yard adds secure equipment and materials storage without waiting on warehouse space.' },
        { title: 'Floodplain-Aware Placement', body: 'The Harris County Flood Control District notes a major flood occurs somewhere in the county about every two years. We plan container placement on firm, elevated ground that stays solid after heavy rain.' },
        { title: 'Houston\'s Own Rulebook', body: 'The City of Houston famously has no conventional zoning: development runs on ordinance codes, and the counties handle development and floodplain permitting. Requirements are set by your local authority and are the buyer\'s responsibility to confirm before purchasing.' },
      ],
    },
    stats: [
      { value: '5', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['77002', '77008', '77029', '77494', '77380', '77584'],
    zoning: [
      { county: 'City of Houston (no zoning; ordinance-based development rules)', office: 'Houston Planning & Development Department, Development Regulations', url: 'https://www.houstontx.gov/planning/DevelopRegs/' },
      { county: 'Harris County (unincorporated)', office: 'Harris County Office of the County Engineer, Permits Division', url: 'https://oce.harriscountytx.gov/Services/Permits' },
      { county: 'Fort Bend County', office: 'Fort Bend County Engineering Department, Development Permits', url: 'https://www.fortbendcountytx.gov/government/departments/county-services/engineering/permits/development-permit' },
      { county: 'Montgomery County', office: 'Montgomery County Environmental Health, Permitting', url: 'https://www.mctx.org/departments/departments_d_-_f/environmental_health/permitting/index.php' },
      { county: 'Brazoria County', office: 'Brazoria County Floodplain Department, Floodplain/Building Permits', url: 'https://www.brazoriacountytx.gov/departments/floodplain' },
      { county: 'Galveston County', office: 'Galveston County Engineering, Floodplain Permitting & Right-of-Way', url: 'https://www.galvestoncountytx.gov/county-offices/engineering-floodplain-right-of-way/floodplain' },
    ],
    geography: {
      interstates: ['I-10', 'I-45', 'I-69', 'I-610'],
      features: ['Houston Ship Channel', 'Buffalo Bayou', 'Galveston Bay'],
    },
    areaProfile: 'Houston sprawls across the flat Gulf Coastal Plain, from the port and petrochemical corridor along the Houston Ship Channel east of downtown to fast-growing master-planned suburbs like Katy, Pearland, and The Woodlands. The Ship Channel complex is the nation\'s largest port by waterborne tonnage, and the surrounding metro is the center of the U.S. energy industry.',
    commonUses: [
      { label: 'Port & distribution overflow storage along the Houston Ship Channel corridor', persona: 'businesses' },
      { label: 'Energy & petrochemical contractor equipment and materials storage', persona: 'businesses' },
      { label: 'New-construction jobsite storage in growth corridors like Katy and The Woodlands', persona: 'contractors' },
      { label: 'Hurricane-season prep & recovery storage for Gulf Coast homeowners', persona: 'homeowners' },
    ],
    usesIntro: 'From the Ship Channel docks to the master-planned suburbs of Katy and The Woodlands, here\'s how Greater Houston puts a container to work.',
    cta: {
      headline: 'Ready for a Houston quote?',
      body: 'Most requests in Greater Houston are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Houston, TX',
      description: withPriceTail('houston-shipping-containers', `Shipping containers for sale in Houston, TX: ${CONDITION.label}${sized('houston-shipping-containers')}, delivered to Harris, Fort Bend and Montgomery counties.`),
    },
  },
  {
    slug: 'new-york-shipping-containers',
    city: 'New York',
    state: 'New York',
    stateSlug: 'new-york',
    region: 'depot',
    eyebrow: 'New York · Five Boroughs',
    saleHeading: 'Used shipping and storage containers for sale across the five boroughs',
    lede: 'From contractor yards in the outer boroughs to driveways in Nassau and Westchester, we deliver steel-clad protection to the New York metro, with straight talk about where a container can actually go.',
    delivery: {
      headline: 'The Five Boroughs, Nassau, & Westchester',
      body: 'Delivered from a depot serving the New York metro. This is the tightest delivery market we serve: parkways are closed to trucks, and much of the urban core has nowhere to set a box, so we plan placement and can scout tight sites before scheduling. Realistic placements are outer-borough lots and yards, Staten Island and eastern Queens driveways, and suburban Nassau and Westchester properties.',
      counties: ['Manhattan (New York County)', 'Brooklyn (Kings County)', 'Queens (Queens County)', 'The Bronx (Bronx County)', 'Staten Island (Richmond County)', 'Nassau County', 'Westchester County'],
    },
    map: {
      bbox: '-74.206,40.513,-73.806,40.913',
      marker: '40.7128,-74.0060',
      title: 'New York, NY delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in New York',
      intro: 'Selling a container into New York honestly means starting with placement, not price. We\'ll tell you upfront whether your site works. If a Brooklyn curb won\'t, a yard in Queens, Staten Island, or the suburbs usually will.',
      features: [
        { title: 'Placement Realism', body: 'Much of the city has nowhere to set a 40-footer, and we say so. We plan around what your site can actually take (outer-borough lots, driveways, and suburban yards) before anything gets scheduled.' },
        { title: 'Truck-Route Planning', body: 'New York\'s parkways are off-limits to trucks, so delivery runs the interstates and designated truck routes. We route the tilt-bed before scheduling, not on delivery day.' },
        { title: 'Permits Are Local', body: 'In the five boroughs that means the NYC Department of Buildings and the citywide Zoning Resolution; in Nassau and Westchester, your town or village. Permit and zoning requirements are set by your local authority and are the buyer\'s responsibility to confirm before purchasing.' },
      ],
    },
    stats: [
      { value: '7', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['10001', '11201', '11101', '10451', '10301'],
    zoning: [
      { county: 'New York City (all five boroughs)', office: 'NYC Department of City Planning, Zoning', url: 'https://www.nyc.gov/content/planning/pages/zoning' },
      { county: 'New York City (all five boroughs)', office: 'NYC Department of Buildings', url: 'https://www.nyc.gov/site/buildings/index.page' },
      { county: 'Nassau County', office: 'Nassau County Planning Division (zoning is administered by Nassau\'s towns, cities & villages)', url: 'https://www.nassaucountyny.gov/2856/Planning-Department' },
      { county: 'Westchester County', office: 'Westchester County Planning Department (zoning is administered by Westchester\'s municipalities)', url: 'https://planning.westchestercountyny.gov/' },
    ],
    geography: {
      interstates: ['I-95', 'I-278', 'I-495', 'I-87', 'I-678'],
      features: ['Hudson River', 'East River', 'New York Harbor'],
    },
    areaProfile: 'The New York metro pairs the East Coast\'s busiest container port, the Port of New York & New Jersey, with construction activity that leads the nation. Density falls off fast from the Manhattan core: Staten Island, eastern Queens, and the Nassau and Westchester suburbs are where the yards, driveways, and industrial lots that make container placement realistic actually are.',
    commonUses: [
      { label: 'Port-adjacent logistics & freight overflow storage (Port of New York & New Jersey)', persona: 'businesses' },
      { label: 'Construction jobsite tool & material storage across the five boroughs', persona: 'contractors' },
      { label: 'Renovation & moving storage on driveways in Staten Island, eastern Queens & the suburbs', persona: 'homeowners' },
      { label: 'Retail & restaurant inventory overflow where commercial square footage is at a premium', persona: 'businesses' },
    ],
    usesIntro: 'From the container terminals of New York Harbor to renovation projects in the outer boroughs, here\'s how the New York metro puts a container to work.',
    cta: {
      headline: 'Ready for a New York quote?',
      body: 'Most requests in the New York metro are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in New York, NY',
      description: withPriceTail('new-york-shipping-containers', `Shipping containers for sale in New York, NY: ${CONDITION.label}${sized('new-york-shipping-containers')}, delivered to the five boroughs, Nassau and Westchester.`),
    },
  },
  {
    slug: 'detroit-shipping-containers',
    city: 'Detroit',
    state: 'Michigan',
    stateSlug: 'michigan',
    region: 'depot',
    eyebrow: 'Detroit · Motor City',
    saleHeading: 'Used shipping and storage containers for sale in Detroit',
    lede: 'From the assembly corridors of the Big Three to the farmland edges of Livingston and St. Clair counties, we deliver steel-clad protection across Metro Detroit.',
    delivery: {
      headline: 'Wayne, Oakland, & Macomb',
      body: 'Delivered from a depot serving Metro Detroit via I-75, I-94, I-96, and the I-696 corridor. Flat lake-plain ground makes for easy grades, but spring freeze-thaw can leave unpaved sites soft and Michigan\'s seasonal road weight restrictions can affect truck routing, so we plan placement and timing before scheduling.',
      counties: ['Wayne County', 'Oakland County', 'Macomb County', 'Livingston County', 'St. Clair County'],
    },
    map: {
      bbox: '-83.246,42.131,-82.846,42.531',
      marker: '42.3314,-83.0458',
      title: 'Detroit, MI delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Detroit',
      intro: 'Metro Detroit is the center of the American auto industry (GM downtown, Ford in Dearborn, Stellantis in Auburn Hills), with a deep supplier and skilled-trades economy behind it. That economy runs on parts, tooling, and equipment that need to stay dry.',
      features: [
        { title: 'Supplier-Corridor Storage', body: 'Parts, tooling, and line-side overflow don\'t stop when the warehouse fills. A Wind & Water Tight container puts secure capacity in your own yard, along the same corridors the plants run.' },
        { title: 'Freeze-Thaw Planning', body: 'Great Lakes winters mean spring thaw can soften unpaved ground, and seasonal weight restrictions hit many county and local roads. We schedule around the thaw window instead of fighting it.' },
        { title: 'Township-Level Zoning', body: 'In Michigan, zoning is adopted at the city, township, or village level; the county offices we list are your starting points. Permit and zoning requirements are set by your local authority and are the buyer\'s responsibility to confirm before purchasing.' },
      ],
    },
    stats: [
      { value: '5', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['48226', '48201', '48126', '48089', '48083'],
    zoning: [
      { county: 'Wayne County', office: 'City of Detroit Buildings, Safety Engineering & Environmental Department (BSEED), Zoning Division (Detroit proper; suburbs zone locally)', url: 'https://detroitmi.gov/departments/buildings-safety-engineering-and-environmental-department' },
      { county: 'Oakland County', office: 'Oakland County Planning, Planning Services: Land Use, Zoning & Policy (zoning itself is by each city/township; county maintains community zoning-ordinance links)', url: 'https://www.oakgov.com/community/community-development/planning-services' },
      { county: 'Macomb County', office: 'Macomb County Planning & Economic Development, Community Planning Division (land use & zoning assistance for local communities)', url: 'https://www.macombgov.org/departments/planning-and-economic-development/planning-services-land-use-zoning-and-policy' },
      { county: 'Livingston County', office: 'Livingston County Department of Planning', url: 'https://milivcounty.gov/plan' },
      { county: 'St. Clair County', office: 'St. Clair County Metropolitan Planning Commission', url: 'https://www.stclaircounty.org/offices/metro/' },
    ],
    geography: {
      interstates: ['I-75', 'I-94', 'I-96', 'I-696', 'I-275'],
      features: ['Detroit River', 'Lake St. Clair'],
    },
    areaProfile: 'Metro Detroit is the center of the American auto industry (GM headquartered downtown, Ford in Dearborn, and Stellantis\' North American base in Auburn Hills), with a deep supplier and skilled-trades economy spread across Wayne, Oakland, and Macomb counties. The tri-county core is densely built urban and suburban ground, while Livingston and St. Clair counties at the metro\'s edges stay largely rural, with working farmland a short drive from the plants.',
    commonUses: [
      { label: 'Automotive supplier parts & tooling overflow storage along the Big Three plant corridors', persona: 'businesses' },
      { label: 'Cross-border freight & logistics overflow storage on the Detroit-Windsor trade corridor', persona: 'businesses' },
      { label: 'Renovation & building-trades jobsite storage across Detroit neighborhoods and the suburban build-out', persona: 'contractors' },
      { label: 'Farm equipment & seasonal storage in Livingston & St. Clair county farmland', persona: 'farmers' },
    ],
    usesIntro: 'From the assembly corridors of the Big Three to the farmland edges of Livingston and St. Clair counties, here\'s how Metro Detroit puts a container to work.',
    cta: {
      headline: 'Ready for a Detroit quote?',
      body: 'Most requests in Metro Detroit are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Detroit, MI',
      description: withPriceTail('detroit-shipping-containers', `Shipping containers for sale in Detroit, MI: ${CONDITION.label}${sized('detroit-shipping-containers')}, delivered to Wayne, Oakland and Macomb counties.`),
    },
    nearby: [
      { slug: 'cleveland-shipping-containers', anchor: 'shipping containers for sale in Cleveland' },
    ],
  },
  {
    slug: 'kansas-city-shipping-containers',
    city: 'Kansas City',
    state: 'Missouri',
    stateSlug: 'missouri',
    region: 'depot',
    eyebrow: 'Kansas City · KC Metro',
    saleHeading: 'Used shipping and storage containers for sale in Kansas City',
    lede: 'From the rail yards in the river bottoms to the row crops of Cass County, we deliver steel-clad protection across the Kansas City metro, both sides of the state line.',
    delivery: {
      headline: 'Jackson, Clay, & Platte',
      body: 'Delivered from a depot serving the Kansas City metro off the I-435 loop and the I-70 and I-35 corridors. Whether it\'s a distribution lot in the river bottoms or acreage south of Harrisonville, we plan placement and can scout tight or soft sites before scheduling, on either side of the state line.',
      counties: ['Jackson County', 'Clay County', 'Platte County', 'Cass County', 'Johnson/Wyandotte (KS)'],
    },
    map: {
      bbox: '-94.779,38.900,-94.379,39.300',
      marker: '39.0997,-94.5786',
      title: 'Kansas City, MO delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Kansas City',
      intro: 'Kansas City is one of the nation\'s busiest rail-freight hubs, with intermodal terminals converging near the river confluence and warehousing anchoring the metro economy. When spring storm season rolls through, locals put equipment under steel. We sell exactly that.',
      features: [
        { title: 'Rail-Hub Overflow', body: 'Multiple Class I railroads and intermodal terminals converge here, and distribution space runs tight. A container on your own lot adds secure freight and equipment overflow without another lease.' },
        { title: 'Storm-Season Steel', body: 'The region\'s most active severe-weather stretch runs roughly April into June, with large hail and tornado risk a spring fact of life. Wind & Water Tight steel beats a tarp every time.' },
        { title: 'Two States, One Metro', body: 'We cover the metro on both sides of the state line, Missouri and Kansas alike. Permit and zoning requirements are set by your local authority and are the buyer\'s responsibility to confirm before purchasing.' },
      ],
    },
    stats: [
      { value: '5', label: 'Counties served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['64106', '64114', '64118', '64151', '64701'],
    zoning: [
      { county: 'Jackson County', office: 'Jackson County Public Works, Development & Construction', url: 'https://www.jacksongov.org/Business/Development-and-Construction/Zoning-Subdivision-Applications' },
      { county: 'Clay County', office: 'Clay County Planning & Zoning Department', url: 'https://www.claycountymo.gov/217/Planning-Zoning-Department' },
      { county: 'Platte County', office: 'Platte County Planning and Zoning Department', url: 'https://www.co.platte.mo.us/planning-and-zoning' },
      { county: 'Cass County', office: 'Cass County Building Codes, Zoning & Environmental Health Department', url: 'https://www.casscounty.com/2144/Building-Codes-Zoning-Environmental-Heal' },
    ],
    geography: {
      interstates: ['I-70', 'I-35', 'I-29', 'I-49', 'I-435', 'I-470'],
      features: ['Missouri River', 'Kansas River'],
    },
    areaProfile: 'Kansas City is one of the nation\'s busiest rail-freight hubs: multiple Class I railroads and intermodal terminals converge near the confluence of the Kansas and Missouri rivers, and warehousing and distribution anchor the metro economy. The city itself spreads across four Missouri counties, from the Jackson County urban core to the fast-growing Northland suburbs of Clay and Platte counties, with working row-crop and cattle farms across Cass County to the south.',
    commonUses: [
      { label: 'Rail & intermodal freight overflow storage around KC\'s Class I railroad hub', persona: 'businesses' },
      { label: 'New-construction jobsite storage in the fast-growing Northland (Clay & Platte counties)', persona: 'contractors' },
      { label: 'Farm equipment, hay & grain-season storage in Cass County and the outer Clay-Platte farmland', persona: 'farmers' },
      { label: 'Manufacturing & supplier overflow storage in the Claycomo auto-assembly corridor', persona: 'businesses' },
    ],
    usesIntro: 'From the rail yards in the river bottoms to the row crops of Cass County, here\'s how Kansas City puts a container to work.',
    cta: {
      headline: 'Ready for a Kansas City quote?',
      body: 'Most requests in the KC metro are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Kansas City, MO',
      description: withPriceTail('kansas-city-shipping-containers', `Shipping containers for sale in Kansas City, MO: ${CONDITION.label}${sized('kansas-city-shipping-containers')}, delivered to Jackson, Clay and Platte counties.`),
    },
  },
  // Charlotte, added 2026-10-21. Ground truth: UDO Project/.outputs/research/locations/2026-10-21-charlotte.md
  // (grade A and B rows only). Depot confirmed by the owner 2026-10-21. Delivery is not limited to the
  // listed counties (owner, 2026-10-21: "We deliver anywhere."). Mecklenburg County is the county
  // named in delivery.counties, stats, the headline and the SEO description, and the six Mecklenburg
  // towns are named only as places that run their own zoning.
  {
    slug: 'charlotte-shipping-containers',
    city: 'Charlotte',
    state: 'North Carolina',
    stateSlug: 'north-carolina',
    region: 'depot',
    eyebrow: 'Charlotte · Mecklenburg County',
    saleHeading: 'Used shipping and storage containers for sale in Charlotte',
    lede: 'From Uptown to the edges of Mecklenburg County, we deliver used steel containers across Charlotte. Every quote is priced to your ZIP.',
    delivery: {
      headline: 'Mecklenburg County',
      body: `Delivered from a depot that serves Charlotte, by way of I-77, I-85 and the I-485 loop. We cover Mecklenburg County, and every quote is priced to your ZIP. Almost all deliveries take about two weeks, and we'll give you an honest window before you commit.${winterNoticeSuffix} We plan placement and can talk through tight or soft sites before scheduling.`,
      counties: ['Mecklenburg County'],
    },
    map: {
      bbox: '-81.043,35.027,-80.643,35.427',
      marker: '35.2271,-80.8431',
      title: 'Charlotte, NC delivery area map',
    },
    content: {
      h2: 'Buying a used shipping container in Charlotte',
      intro: 'Charlotte is growing fast. The U.S. Census Bureau\'s latest estimates show it gained 20,731 residents from 2024 to 2025, more than any other U.S. city. More homes and more building mean more need for safe storage. We stock used Wind & Water Tight containers. New (one-trip) and Cargo Worthy containers are by special request, and so are 10ft sizes.',
      features: [
        { title: 'Plan for Red Clay', body: 'The red clay soils common to the Piedmont drain slowly and turn soft and sticky when wet. Plan for a firm, level spot that drains well. You can check your lot on the Charlotte-Mecklenburg flood maps, and the city notes that flooding can happen both inside and outside the mapped floodplains.' },
        { title: 'Rain in Every Month', body: 'Charlotte gets about 43.6 inches of rain a year, and every month brings at least 3 inches. It also sees about 58 days a year with a low at or below freezing and about 49 days at 90°F or hotter. Weather like that can cause condensation inside any steel box, so plan for it before you load up.' },
        { title: 'Know Who to Ask', body: 'Inside Charlotte, zoning questions go to the City of Charlotte Planning, Design & Development department. Ask them how Article 17 of the city\'s Unified Development Ordinance applies to your lot and your plans. Mecklenburg County Code Enforcement handles building permits for Charlotte and for the towns of Davidson, Cornelius, Huntersville, Matthews, Mint Hill and Pineville, and those six towns do their own zoning. Permit and zoning requirements are set by your local authority and are the buyer\'s responsibility to confirm before purchasing.' },
      ],
    },
    stats: [
      { value: '1', label: 'County served' },
      { value: 'WWT', label: 'One honest grade' },
      { value: 'Family-owned', label: 'Regional dealer' },
    ],
    primaryZips: ['28202', '28204', '28208'],
    zoning: [
      { county: 'City of Charlotte', office: 'City of Charlotte Planning, Design & Development, Unified Development Ordinance', url: 'https://charlotteudo.org/articles/' },
      { county: 'Mecklenburg County', office: 'Mecklenburg County Code Enforcement, Permitting', url: 'https://code.mecknc.gov/permitting' },
    ],
    geography: {
      interstates: ['I-77', 'I-85', 'I-485'],
      features: ['Lake Norman', 'Mountain Island Lake', 'Lake Wylie'],
    },
    areaProfile: 'Charlotte sits in Mecklenburg County, on the North Carolina Piedmont. I-77 and I-85 run through the city, and I-485 is a 67-mile loop around it. The Charlotte Regional Business Alliance names advanced manufacturing, financial services, and logistics and distribution as the key sectors here. Norfolk Southern built its Charlotte Regional Intermodal Facility at Charlotte Douglas International Airport to move containers between trucks and trains. Along the Catawba River, Lake Norman, Mountain Island Lake and Lake Wylie line the county.',
    commonUses: [
      { label: 'Overflow storage for logistics and distribution businesses along the I-77 and I-85 corridors', persona: 'businesses' },
      { label: 'Parts and equipment storage for Charlotte-area manufacturers', persona: 'businesses' },
      { label: 'Jobsite storage for building projects across fast-growing Mecklenburg County', persona: 'contractors' },
      { label: 'Home and garage overflow storage (in an HOA neighborhood, check its rules first)', persona: 'homeowners' },
    ],
    usesIntro: 'From warehouse lots near the interstates to backyards across Mecklenburg County, here\'s how Charlotte puts a container to work.',
    cta: {
      headline: 'Ready for a Charlotte quote?',
      body: 'Most requests in Mecklenburg County are answered within 4 business hours.',
    },
    seo: {
      title: 'Used Shipping Containers for Sale in Charlotte, NC',
      description: withPriceTail('charlotte-shipping-containers', `Shipping containers for sale in Charlotte, NC: ${CONDITION.label}${sized('charlotte-shipping-containers')}, delivered to Mecklenburg County.`),
    },
    nearby: [
      { slug: 'charleston-shipping-containers', anchor: 'used shipping containers in Charleston' },
    ],
  },
];
