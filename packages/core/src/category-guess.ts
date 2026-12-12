export type GuessedCategoryId =
  | "activities"
  | "car"
  | "childcare"
  | "clothing"
  | "coffee"
  | "dining"
  | "drinks"
  | "education"
  | "entertainment"
  | "flights"
  | "fuel"
  | "furniture"
  | "games"
  | "general"
  | "gifts"
  | "groceries"
  | "household"
  | "insurance"
  | "internet"
  | "lodging"
  | "maintenance"
  | "medical"
  | "music"
  | "parking"
  | "pets"
  | "rent"
  | "sports"
  | "subscriptions"
  | "taxi"
  | "transit"
  | "utilities"

// Mirrors api/internal/domain/category/guess.go: whole-word, case-insensitive,
// simple plurals, and the longest phrase wins so "gas bill" is utilities while "gas" is fuel.
const GUESS_KEYWORDS: Readonly<
  Record<Exclude<GuessedCategoryId, "general">, readonly string[]>
> = {
  dining: [
    "restaurant",
    "dinner",
    "lunch",
    "breakfast",
    "brunch",
    "pizza",
    "sushi",
    "pasta",
    "ramen",
    "burger",
    "taco",
    "sandwich",
    "takeout",
    "takeaway",
    "doordash",
    "grubhub",
    "dining out",
  ],
  groceries: [
    "groceries",
    "supermarket",
    "costco",
    "walmart",
    "safeway",
    "kroger",
    "tesco",
    "aldi",
    "lidl",
    "superstore",
    "produce",
    "farmers market",
    "whole foods",
  ],
  drinks: [
    "beer",
    "wine",
    "liquor",
    "whiskey",
    "whisky",
    "cocktail",
    "brewery",
    "pub",
    "bar",
    "drink",
    "booze",
  ],
  coffee: [
    "coffee",
    "cafe",
    "café",
    "espresso",
    "latte",
    "cappuccino",
    "starbucks",
    "barista",
    "coffee shop",
  ],
  rent: ["rent", "landlord", "lease", "tenancy", "mortgage", "sublet"],
  utilities: [
    "utilities",
    "utility",
    "hydro",
    "electric",
    "electricity",
    "heating",
    "heat",
    "water",
    "sewer",
    "trash",
    "garbage",
    "recycling",
    "water bill",
    "electric bill",
    "electricity bill",
    "power bill",
    "gas bill",
    "energy bill",
    "heating bill",
  ],
  internet: [
    "internet",
    "wifi",
    "broadband",
    "fiber",
    "fibre",
    "comcast",
    "xfinity",
    "phone bill",
    "internet bill",
    "cable bill",
  ],
  household: [
    "household",
    "supplies",
    "soap",
    "detergent",
    "cleaning",
    "toiletries",
    "shampoo",
    "paper towels",
    "toilet paper",
    "trash bags",
    "dish soap",
    "vacuum",
  ],
  furniture: [
    "furniture",
    "sofa",
    "couch",
    "chair",
    "desk",
    "mattress",
    "ikea",
    "lamp",
    "wardrobe",
    "dresser",
  ],
  maintenance: [
    "maintenance",
    "repair",
    "handyman",
    "plumber",
    "plumbing",
    "tools",
    "paint",
    "renovation",
    "contractor",
    "home depot",
  ],
  pets: [
    "pet",
    "vet",
    "veterinary",
    "dog",
    "cat",
    "puppy",
    "kitten",
    "groomer",
    "litter",
    "kibble",
    "pet food",
    "dog food",
  ],
  fuel: [
    "fuel",
    "gas",
    "petrol",
    "gasoline",
    "diesel",
    "exxon",
    "chevron",
    "sunoco",
    "arco",
    "gas station",
    "petrol station",
  ],
  parking: [
    "parking",
    "garage",
    "parkade",
    "valet",
    "toll",
    "meter",
    "parking garage",
    "parking meter",
    "parking ticket",
    "airport parking",
  ],
  taxi: ["taxi", "uber", "lyft", "cab", "rideshare", "ride share", "didi"],
  transit: [
    "transit",
    "bus",
    "train",
    "subway",
    "metro",
    "tram",
    "ferry",
    "amtrak",
    "bus ticket",
    "train ticket",
  ],
  flights: [
    "plane",
    "airplane",
    "airline",
    "airfare",
    "flight",
    "jetblue",
    "ryanair",
    "easyjet",
    "plane ticket",
  ],
  car: [
    "car",
    "auto",
    "mechanic",
    "tires",
    "tyres",
    "carwash",
    "dealership",
    "dmv",
    "oil change",
    "car wash",
    "car repair",
    "car lease",
  ],
  lodging: [
    "airbnb",
    "hotel",
    "hostel",
    "motel",
    "vrbo",
    "booking",
    "inn",
    "resort",
    "lodge",
    "camping",
    "campground",
    "bed and breakfast",
  ],
  activities: [
    "tour",
    "museum",
    "excursion",
    "sightseeing",
    "zoo",
    "aquarium",
    "attraction",
    "ticket",
    "theme park",
    "national park",
    "amusement park",
    "guided tour",
    "disneyland",
    "disney world",
  ],
  medical: [
    "medical",
    "doctor",
    "dentist",
    "dental",
    "pharmacy",
    "prescription",
    "hospital",
    "clinic",
    "optometrist",
    "therapist",
    "therapy",
    "copay",
    "urgent care",
  ],
  insurance: [
    "insurance",
    "deductible",
    "policy",
    "geico",
    "allstate",
    "progressive",
    "car insurance",
    "health insurance",
    "home insurance",
    "renters insurance",
    "insurance premium",
  ],
  clothing: [
    "clothing",
    "clothes",
    "shirt",
    "shoe",
    "sneakers",
    "jeans",
    "jacket",
    "sweater",
    "zara",
    "uniqlo",
    "dress",
  ],
  gifts: [
    "gift",
    "present",
    "birthday",
    "wedding",
    "donation",
    "charity",
    "flowers",
    "bouquet",
    "gift card",
  ],
  education: [
    "education",
    "tuition",
    "school",
    "university",
    "college",
    "course",
    "semester",
    "textbook",
    "tutor",
    "exam",
    "school supplies",
    "student loan",
  ],
  childcare: [
    "childcare",
    "daycare",
    "nanny",
    "babysitter",
    "babysitting",
    "sitter",
    "preschool",
    "kindergarten",
  ],
  subscriptions: [
    "subscription",
    "membership",
    "netflix",
    "spotify",
    "hulu",
    "disney",
    "icloud",
    "dropbox",
    "adobe",
    "patreon",
    "audible",
    "amazon prime",
    "youtube premium",
  ],
  entertainment: [
    "entertainment",
    "movie",
    "cinema",
    "theater",
    "theatre",
    "concert",
    "festival",
    "comedy",
    "broadway",
    "movie ticket",
  ],
  games: [
    "game",
    "steam",
    "playstation",
    "xbox",
    "nintendo",
    "arcade",
    "video game",
    "board game",
  ],
  sports: [
    "sport",
    "gym",
    "fitness",
    "yoga",
    "marathon",
    "soccer",
    "football",
    "basketball",
    "tennis",
    "climbing",
    "pilates",
    "gym membership",
  ],
  music: [
    "music",
    "album",
    "vinyl",
    "guitar",
    "piano",
    "deezer",
    "soundcloud",
    "apple music",
    "music lesson",
  ],
}

type Keyword = {
  forms: readonly (readonly string[])[]
  id: Exclude<GuessedCategoryId, "general">
  phrase: string
}

const wordForms = (word: string): readonly string[] => {
  const forms = [word, `${word}s`, `${word}es`]
  if (word.endsWith("y")) {
    forms.push(`${word.slice(0, -1)}ies`)
  }
  if (word.endsWith("ies") && word.length > 3) {
    forms.push(`${word.slice(0, -3)}y`)
  }
  if (word.endsWith("es") && word.length > 2) {
    forms.push(word.slice(0, -2))
  }
  if (word.endsWith("s") && word.length > 1) {
    forms.push(word.slice(0, -1))
  }
  return forms
}

const tokenize = (description: string) =>
  description
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0)

const containsPhrase = (
  tokens: readonly string[],
  forms: readonly (readonly string[])[]
) => {
  for (let start = 0; start + forms.length <= tokens.length; start += 1) {
    let matched = true
    for (let offset = 0; offset < forms.length; offset += 1) {
      const form = forms[offset]
      const token = tokens[start + offset]
      if (!form || token === undefined || !form.includes(token)) {
        matched = false
        break
      }
    }
    if (matched) {
      return true
    }
  }
  return false
}

const KEYWORDS: readonly Keyword[] = Object.entries(GUESS_KEYWORDS)
  .flatMap(([id, phrases]) =>
    phrases.map((phrase) => ({
      forms: phrase.split(" ").map(wordForms),
      id: id as Keyword["id"],
      phrase,
    }))
  )
  .sort((left, right) => {
    if (left.forms.length !== right.forms.length) {
      return right.forms.length - left.forms.length
    }
    if (left.phrase.length !== right.phrase.length) {
      return right.phrase.length - left.phrase.length
    }
    return left.phrase < right.phrase ? -1 : 1
  })

// guessCategory mirrors the API's server-side guess so the editor can show the
// category while typing; the server still decides when no category was picked.
export const guessCategory = (description: string): GuessedCategoryId => {
  const tokens = tokenize(description)
  if (tokens.length === 0) {
    return "general"
  }

  for (const keyword of KEYWORDS) {
    if (containsPhrase(tokens, keyword.forms)) {
      return keyword.id
    }
  }

  return "general"
}
