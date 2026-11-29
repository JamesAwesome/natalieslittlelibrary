import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Book, Cover } from "./BookCard";

test("a cover asks for no referrer, so the image host is not told which page it was shown on", () => {
  const { container } = render(<Book title="T" authors={[]} coverUrl="https://books.google.com/books/content?id=abc" />);
  const img = container.querySelector("img.cover");
  expect(img).toHaveAttribute("src", "/covers/gb/books/content?id=abc");
  expect(img).toHaveAttribute("referrerpolicy", "no-referrer");
  expect(screen.getByText("T")).toBeInTheDocument();
});

test("a null cover shows the title tile", () => {
  const { container } = render(<Cover url={null} title="Beowulf" authors={[]} />);
  expect(screen.getByText("Beowulf")).toBeInTheDocument();
  expect(container.querySelector("img")).toBeNull();
  expect(screen.queryByText("Cover didn’t load")).toBeNull();
  expect(container.firstElementChild).toHaveAttribute("data-state", "none");
});

test("a cover that fails to load says so", () => {
  const { container } = render(<Cover url="https://example.test/c.jpg" title="Beowulf" authors={["Anon"]} />);
  fireEvent.error(container.querySelector("img")!);
  expect(screen.getByText("Cover didn’t load")).toBeInTheDocument();
  expect(screen.getByText("Beowulf")).toBeInTheDocument();
  expect(container.firstElementChild).toHaveAttribute("data-state", "failed");
});

test("a loaded cover has no tile text", () => {
  const { container } = render(<Cover url="https://example.test/c.jpg" title="Beowulf" authors={["Anon"]} />);
  expect(container.querySelector("img")).not.toBeNull();
  expect(screen.queryByText("Beowulf")).toBeNull();
  expect(screen.queryByText("Cover didn’t load")).toBeNull();
  expect(container.firstElementChild).toHaveAttribute("data-state", "loaded");
});

test("the cover is hidden from assistive tech", () => {
  const { container } = render(<Cover url={null} title="Beowulf" authors={[]} />);
  expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
});

const stored = "https://covers.openlibrary.org/b/id/12345-M.jpg";
const proxiedStored = "/covers/ol/b/id/12345-M.jpg";
const proxiedLarger = "/covers/ol/b/id/12345-L.jpg?default=false";
const loadWith = (img: Element, naturalWidth: number) => {
  Object.defineProperty(img, "naturalWidth", { value: naturalWidth, configurable: true });
  fireEvent.load(img);
};

test("a hero cover shows the image the wall already has, while the larger one loads beside it, hidden", () => {
  const { container } = render(<Cover url={stored} title="T" authors={[]} size="hero" />);
  expect(container.querySelector("img.cover")).toHaveAttribute("src", proxiedStored);
  const sharper = container.querySelector("img[hidden]");
  expect(sharper).toHaveAttribute("src", proxiedLarger);
  expect(sharper).toHaveAttribute("loading", "eager");
  expect(sharper).not.toHaveClass("cover");
});

test("once the larger image has loaded, the hero shows it", () => {
  const { container } = render(<Cover url={stored} title="T" authors={[]} size="hero" />);
  loadWith(container.querySelector("img.cover")!, 180);
  loadWith(container.querySelector("img[hidden]")!, 500);
  expect(container.querySelector("img.cover")).toHaveAttribute("src", proxiedLarger);
  expect(container.querySelector("img[hidden]")).toBeNull();
  expect(container.querySelectorAll("img")).toHaveLength(1);
  expect(container.firstElementChild).toHaveAttribute("data-ready");
});

test("a larger image that fails, or is a 1x1 placeholder, leaves the hero on the image it has", () => {
  for (const miss of [(img: Element) => fireEvent.error(img), (img: Element) => loadWith(img, 1)]) {
    const { container, unmount } = render(<Cover url={stored} title="T" authors={[]} size="hero" />);
    loadWith(container.querySelector("img.cover")!, 180);
    miss(container.querySelector("img[hidden]")!);
    expect(container.querySelector("img[hidden]")).toBeNull();
    expect(container.querySelector("img.cover")).toHaveAttribute("src", proxiedStored);
    expect(container.firstElementChild).toHaveAttribute("data-ready");
    unmount();
  }
});

test("a larger image that fails once shown goes back to the image it replaced, or to the failed tile", () => {
  const { container } = render(<Cover url={stored} title="T" authors={[]} size="hero" />);
  loadWith(container.querySelector("img[hidden]")!, 500);
  fireEvent.error(container.querySelector("img.cover")!);
  expect(container.querySelector("img.cover")).toHaveAttribute("src", proxiedStored);
  expect(container.querySelector("img[hidden]")).toBeNull();

  const again = render(<Cover url={stored} title="T" authors={[]} size="hero" />).container;
  fireEvent.error(again.querySelector("img.cover")!);
  fireEvent.error(again.querySelector("img.cover")!);
  loadWith(again.querySelector("img[hidden]")!, 500);
  loadWith(again.querySelector("img.cover")!, 1);
  expect(again.querySelector("img")).toBeNull();
  expect(again.firstElementChild).toHaveAttribute("data-state", "failed");
});

test("a hero tries the proxied stored image, then the stored one direct; the larger one still rescues it", () => {
  const { container } = render(<Cover url={stored} title="T" authors={[]} size="hero" />);
  fireEvent.error(container.querySelector("img.cover")!);
  expect(container.querySelector("img.cover")).toHaveAttribute("src", stored);
  fireEvent.error(container.querySelector("img.cover")!);
  expect(container.querySelector("img.cover")).toBeNull();
  expect(container.firstElementChild).toHaveAttribute("data-state", "failed");
  loadWith(container.querySelector("img[hidden]")!, 500);
  expect(container.querySelector("img.cover")).toHaveAttribute("src", proxiedLarger);
  expect(container.firstElementChild).toHaveAttribute("data-state", "loaded");
});

test("a hero gives up once every image has failed, the larger one included", () => {
  const { container } = render(<Cover url={stored} title="T" authors={[]} size="hero" />);
  fireEvent.error(container.querySelector("img[hidden]")!);
  fireEvent.error(container.querySelector("img.cover")!);
  fireEvent.error(container.querySelector("img.cover")!);
  expect(container.querySelector("img")).toBeNull();
  expect(container.firstElementChild).toHaveAttribute("data-state", "failed");
});

test("a hero whose stored URL has no larger size loads only that one", () => {
  const { container } = render(<Cover url="https://books.google.com/books/content?id=abc" title="T" authors={[]} size="hero" />);
  expect(container.querySelectorAll("img")).toHaveLength(1);
  expect(container.querySelector("img.cover")).toHaveAttribute("src", "/covers/gb/books/content?id=abc");
});

test("wall, row and card covers try the proxied stored URL, then the direct one", () => {
  for (const size of ["wall", "row", "card"] as const) {
    const { container, unmount } = render(<Cover url={stored} title="T" authors={[]} size={size} />);
    expect(container.querySelector("img")).toHaveAttribute("src", proxiedStored);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toHaveAttribute("src", stored);
    fireEvent.error(container.querySelector("img")!);
    expect(container.firstElementChild).toHaveAttribute("data-state", "failed");
    unmount();
  }
});

test("a cover URL of no allowed shape is tried once, as is", () => {
  for (const size of ["row", "hero"] as const) {
    const { container, unmount } = render(<Cover url="https://covers.invalid/x.jpg" title="T" authors={[]} size={size} />);
    expect(container.querySelector("img")).toHaveAttribute("src", "https://covers.invalid/x.jpg");
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.firstElementChild).toHaveAttribute("data-state", "failed");
    unmount();
  }
});

test("the image carries width and height, so its box is reserved before it loads", () => {
  const { container } = render(<Cover url={stored} title="T" authors={[]} size="row" />);
  expect(container.querySelector("img")).toHaveAttribute("width", "64");
  expect(container.querySelector("img")).toHaveAttribute("height", "96");
});

test("a 1x1 placeholder answered with 200 counts as a failed load", () => {
  const { container } = render(<Cover url={stored} title="T" authors={[]} size="wall" />);
  loadWith(container.querySelector("img")!, 1);
  expect(container.querySelector("img")).toHaveAttribute("src", stored);
  loadWith(container.querySelector("img")!, 1);
  expect(container.firstElementChild).toHaveAttribute("data-state", "failed");
  expect(screen.getByText("Cover didn’t load")).toBeInTheDocument();
});

test("a blank (1x1) proxied answer moves on to the next attempt", () => {
  const { container } = render(<Cover url={stored} title="T" authors={[]} size="hero" />);
  loadWith(container.querySelector("img.cover")!, 1);
  expect(container.querySelector("img.cover")).toHaveAttribute("src", stored);
  loadWith(container.querySelector("img.cover")!, 180);
  expect(container.firstElementChild).toHaveAttribute("data-state", "loaded");
  expect(container.firstElementChild).toHaveAttribute("data-ready");
});

test("a new url starts over: a failure does not stick, and a hero asks for the larger image again", () => {
  const { container, rerender } = render(<Cover url="https://example.test/a.jpg" title="A" authors={[]} size="hero" />);
  fireEvent.error(container.querySelector("img")!);
  expect(container.firstElementChild).toHaveAttribute("data-state", "failed");
  rerender(<Cover url={stored} title="B" authors={[]} size="hero" />);
  expect(container.firstElementChild).toHaveAttribute("data-state", "loaded");
  expect(container.querySelector("img.cover")).toHaveAttribute("src", proxiedStored);
  expect(container.querySelector("img[hidden]")).toHaveAttribute("src", proxiedLarger);
  fireEvent.error(container.querySelector("img[hidden]")!);
  rerender(<Cover url="https://covers.openlibrary.org/b/id/999-M.jpg" title="C" authors={[]} size="hero" />);
  expect(container.querySelector("img[hidden]")).toHaveAttribute("src", "/covers/ol/b/id/999-L.jpg?default=false");
});

test("the no-cover tile shows the title and the first author only", () => {
  const { container } = render(<Cover url={null} title="Beowulf" authors={["Anon", "Second"]} />);
  expect(container.querySelector(".cover-tile-title")).toHaveTextContent("Beowulf");
  expect(container.querySelector(".cover-tile-author")).toHaveTextContent("Anon");
  expect(screen.queryByText("Second")).toBeNull();
});

test("Book's title is an h2", () => {
  render(<Book title="Dune" authors={[]} coverUrl={null} />);
  expect(screen.getByRole("heading", { level: 2, name: "Dune" })).toBeInTheDocument();
});

test("Pair's book card keeps its 96 by 144 cover, the proxied stored image, and loads it lazily", () => {
  const { container } = render(<Book title="T" authors={[]} coverUrl={stored} />);
  const img = container.querySelector("img")!;
  expect(img).toHaveAttribute("src", proxiedStored);
  expect(img).toHaveAttribute("width", "96");
  expect(img).toHaveAttribute("height", "144");
  expect(img).toHaveAttribute("loading", "lazy");
});

test("the hero cover loads at once; the book page opens on it", () => {
  const { container } = render(<Cover url={stored} title="T" authors={[]} size="hero" />);
  expect(container.querySelector("img.cover")).toHaveAttribute("loading", "eager");
});
