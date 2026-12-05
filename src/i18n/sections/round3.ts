import type { Section } from "./types";

// Round 3 strings: phone + "Other" college, completing the profile, permanent anonymous name, inbox, group-message
// actions, flats, listing owner actions, admin removal reasons, reveal warning, empty states.
const round3: Section = {
  en: {
    phone: {
      label: "Mobile number", placeholder: "98765 43210", prefix: "+91",
      help: "Private: never shown to anyone on Unicycle. Used only for account safety.",
      invalid: "Enter a valid Indian mobile number (10 digits starting with 6–9)",
      current: "Saved: {masked}", change: "Change number", save: "Save number", saved: "Mobile number saved",
    },
    other: {
      option: "Other — my college isn't listed", collegeName: "College name", collegeNamePlaceholder: "Full name of your college",
      city: "City", cityPlaceholder: "Choose your city", otherCity: "Other city", otherCityName: "Your city",
      help: "We'll review it and may add your college to the list.",
      nameRequired: "Enter your college name", cityRequired: "Choose your city",
    },
    complete: {
      title: "Complete your profile", subtitle: "We need a couple of details before you continue.",
      phoneWhy: "Add your mobile number to keep using Unicycle. It stays private.",
    },
    alias: {
      chip: "Anonymous · {name}", permanent: "This is your anonymous name everywhere on Unicycle. It never changes.",
      useName: "Use my name", goAnon: "Go anonymous",
    },
    reveal: {
      title: "Reveal your name in this chat?",
      step1: "Your anonymous name {alias} is the same everywhere on Unicycle.",
      step2: "If you reveal, this person will know that {alias} is you — and can recognise ALL posts, comments and messages you have ever written as {alias}, in every community.",
      step3: "This can't be undone. People can sometimes guess identities from writing style or timing anyway.",
      continue: "I understand, continue", confirm: "Reveal my name", cancel: "Keep me anonymous",
      note: "Your anonymous name is the same in every community and chat. Revealing it to one person links it to you for them.",
      short: "Reveal name",
    },
    inbox: {
      all: "All", dms: "DMs", groups: "Groups", search: "Search chats and messages", empty: "No chats yet",
      emptyGroups: "Join communities to see their group chats here.", emptyDms: "No direct messages yet.",
      request: "Message request", muted: "Muted", members: "{count} members", groupHint: "Community group chat",
      noResults: "No chats match “{q}”",
    },
    groupMsg: {
      message: "Message", messageAnon: "Message anonymously", messageNamed: "Message with my name", report: "Report",
      title: "Message {name}", firstMessage: "Write a first message…", send: "Send", sent: "Message sent",
      fromChat: "from {community} chat",
    },
    flats: {
      chip: "Flats", title: "Flats, rooms & PG", type: "Type", flat: "Flat", room: "Room", pg: "PG",
      rent: "Monthly rent (₹)", perMonth: "/month", deposit: "Deposit (₹, optional)", furnished: "Furnished",
      unfurnished: "Unfurnished", semi: "Semi-furnished", fully: "Fully furnished",
      bedrooms: "Bedrooms", bathrooms: "Bathrooms", locality: "Locality / area", localityPlaceholder: "e.g. Kolar Road",
      availableFrom: "Available from", availableNow: "Available now", preferredTenant: "Preferred tenant",
      tenant_any: "Anyone", tenant_boys: "Boys", tenant_girls: "Girls", tenant_family: "Family",
      amenities: "Amenities", enquire: "Enquire", rentRange: "Rent range", anyType: "Any type", minBedrooms: "Min. bedrooms",
      availableBy: "Available by", clear: "Clear filters", empty: "No flats match these filters yet.",
      safetyTitle: "Stay safe when renting",
      safety1: "Visit the place in person before paying anything.",
      safety2: "Never pay an advance or token amount to someone you haven't met.",
      safety3: "Unicycle doesn't handle payments, brokerage or property verification.",
      newOption: "Flat / room / PG", cityWide: "Flats are shown to everyone in your city.",
    },
    listing: {
      edit: "Edit", markSold: "Mark as sold", markRented: "Mark as rented", markAvailable: "Mark as available again",
      delete: "Delete", sold: "Sold", rented: "Rented", deleteTitle: "Delete this listing?",
      deleteBody: "It will disappear from the marketplace, search and wishlists. Chats about it stay, marked as no longer available. This can't be undone.",
      deleted: "Listing deleted", soldDone: "Marked as sold", rentedDone: "Marked as rented", availableDone: "Listing is live again",
      remove: "Remove listing", removed: "Listing removed", unavailable: "Listing no longer available",
      soldNotice: "This listing has been marked as sold.", unavailableCity: "The marketplace isn't available in your city yet.",
      unavailableCityHelp: "You chose a city where Unicycle isn't live. You can still use communities and freelancing.",
    },
    removal: {
      delete: "Delete post", title: "Delete this post?", reason: "Reason", spam: "Spam", abuse: "Abuse or harassment",
      illegal: "Illegal content", off_topic: "Off-topic", other: "Other", note: "Note (optional)",
      confirm: "Delete", done: "Post deleted", adminBadge: "Admin",
      body: "The post disappears for everyone. The author is told it was removed, but not by whom.",
    },
    everything: {
      all: "All", myCity: "My city", colleges: "Colleges", global: "Global", suggested: "Suggested for you",
      joinedToggle: "Show joined", joined: "Joined ✓", join: "Join", members: "{count} members", search: "Search communities",
      noResults: "No communities match.", other: "More communities",
    },
  },
  hinglish: {
    phone: {
      label: "Mobile number", placeholder: "98765 43210", prefix: "+91",
      help: "Private hai: Unicycle par kisi ko nahi dikhega. Sirf account safety ke liye.",
      invalid: "Sahi Indian mobile number daalo (10 digit, 6–9 se shuru)",
      current: "Saved: {masked}", change: "Number badlo", save: "Number save karo", saved: "Mobile number save ho gaya",
    },
    other: {
      option: "Other — mera college list mein nahi hai", collegeName: "College ka naam", collegeNamePlaceholder: "College ka poora naam",
      city: "Shehar", cityPlaceholder: "Apna shehar chuno", otherCity: "Doosra shehar", otherCityName: "Aapka shehar",
      help: "Hum review karenge aur aapka college list mein add kar sakte hain.",
      nameRequired: "College ka naam daalo", cityRequired: "Shehar chuno",
    },
    complete: {
      title: "Profile complete karo", subtitle: "Aage badhne se pehle kuch details chahiye.",
      phoneWhy: "Unicycle use karte rehne ke liye mobile number add karo. Ye private rahega.",
    },
    alias: {
      chip: "Anonymous · {name}", permanent: "Ye Unicycle par har jagah aapka anonymous naam hai. Ye kabhi nahi badalta.",
      useName: "Mera naam use karo", goAnon: "Anonymous ho jao",
    },
    reveal: {
      title: "Is chat mein apna naam reveal karna hai?",
      step1: "Aapka anonymous naam {alias} Unicycle par har jagah same hai.",
      step2: "Reveal karne par is insaan ko pata chal jayega ki {alias} aap ho — aur wo aapke {alias} naam se likhe SAARE posts, comments aur messages pehchaan sakega, har community mein.",
      step3: "Ye wapas nahi hoga. Waise bhi log kabhi-kabhi likhne ke style ya timing se pehchaan lete hain.",
      continue: "Samajh gaya, aage badho", confirm: "Mera naam reveal karo", cancel: "Anonymous hi rehne do",
      note: "Aapka anonymous naam har community aur chat mein same hai. Ek insaan ko reveal karne se unke liye wo aapse jud jata hai.",
      short: "Naam batao",
    },
    inbox: {
      all: "Sab", dms: "DMs", groups: "Groups", search: "Chats aur messages search karo", empty: "Abhi koi chat nahi",
      emptyGroups: "Communities join karo, unke group chats yahan dikhenge.", emptyDms: "Abhi koi direct message nahi.",
      request: "Message request", muted: "Muted", members: "{count} members", groupHint: "Community group chat",
      noResults: "“{q}” se koi chat match nahi hui",
    },
    groupMsg: {
      message: "Message", messageAnon: "Anonymous message karo", messageNamed: "Apne naam se message karo", report: "Report",
      title: "{name} ko message", firstMessage: "Pehla message likho…", send: "Bhejo", sent: "Message bhej diya",
      fromChat: "{community} chat se",
    },
    flats: {
      chip: "Flats", title: "Flats, rooms aur PG", type: "Type", flat: "Flat", room: "Room", pg: "PG",
      rent: "Monthly kiraya (₹)", perMonth: "/mahina", deposit: "Deposit (₹, optional)", furnished: "Furnished",
      unfurnished: "Unfurnished", semi: "Semi-furnished", fully: "Fully furnished",
      bedrooms: "Bedrooms", bathrooms: "Bathrooms", locality: "Locality / area", localityPlaceholder: "jaise Kolar Road",
      availableFrom: "Kab se available", availableNow: "Abhi available", preferredTenant: "Kiske liye",
      tenant_any: "Koi bhi", tenant_boys: "Ladke", tenant_girls: "Ladkiyan", tenant_family: "Family",
      amenities: "Suvidhayein", enquire: "Poochho", rentRange: "Kiraya range", anyType: "Koi bhi type", minBedrooms: "Kam se kam bedrooms",
      availableBy: "Tab tak available", clear: "Filters hatao", empty: "In filters se abhi koi flat nahi mila.",
      safetyTitle: "Kiraye par lete waqt safe raho",
      safety1: "Paise dene se pehle jagah khud jaakar dekho.",
      safety2: "Jisse mile nahi ho, use kabhi advance ya token amount mat do.",
      safety3: "Unicycle payment, brokerage ya property verification nahi karta.",
      newOption: "Flat / room / PG", cityWide: "Flats aapke shehar mein sabko dikhte hain.",
    },
    listing: {
      edit: "Edit", markSold: "Sold mark karo", markRented: "Rented mark karo", markAvailable: "Phir se available karo",
      delete: "Delete", sold: "Sold", rented: "Rented", deleteTitle: "Ye listing delete karni hai?",
      deleteBody: "Ye marketplace, search aur wishlists se hat jayegi. Iske baare mein chats rahenge, 'available nahi' likha hoga. Ye wapas nahi hoga.",
      deleted: "Listing delete ho gayi", soldDone: "Sold mark ho gaya", rentedDone: "Rented mark ho gaya", availableDone: "Listing phir se live hai",
      remove: "Listing hatao", removed: "Listing hata di", unavailable: "Listing ab available nahi",
      soldNotice: "Ye listing sold mark ho chuki hai.", unavailableCity: "Aapke shehar mein marketplace abhi available nahi hai.",
      unavailableCityHelp: "Aapne aisa shehar chuna jahan Unicycle abhi live nahi. Communities aur freelancing phir bhi use kar sakte ho.",
    },
    removal: {
      delete: "Post delete karo", title: "Ye post delete karni hai?", reason: "Wajah", spam: "Spam", abuse: "Gaali / harassment",
      illegal: "Gair-kanooni content", off_topic: "Off-topic", other: "Kuch aur", note: "Note (optional)",
      confirm: "Delete", done: "Post delete ho gayi", adminBadge: "Admin",
      body: "Post sabke liye hat jayegi. Author ko bataya jayega ki hata di gayi, par kisne — ye nahi.",
    },
    everything: {
      all: "Sab", myCity: "Mera shehar", colleges: "Colleges", global: "Global", suggested: "Aapke liye",
      joinedToggle: "Joined dikhao", joined: "Joined ✓", join: "Join", members: "{count} members", search: "Communities search karo",
      noResults: "Koi community match nahi hui.", other: "Aur communities",
    },
  },
};

export default round3;
