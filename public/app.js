const authSection = document.getElementById("authSection");
const taskSection = document.getElementById("taskSection");

const authForm = document.getElementById("authForm");
const authTitle = document.getElementById("authTitle");
const authButton = document.getElementById("authButton");
const authMessage = document.getElementById("authMessage");
const switchAuth = document.getElementById("switchAuth");
const switchText = document.getElementById("switchText");

const taskForm = document.getElementById("taskForm");
const taskList = document.getElementById("taskList");
const taskMessage = document.getElementById("taskMessage");

const nameInput = document.getElementById("name");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const taskTitleInput = document.getElementById("taskTitle");
const taskDescriptionInput = document.getElementById("taskDescription");

let isLogin = false;
let tasks = [];

async function api(url, options = {}) {
  const response = await fetch(url, {
    method: options.method || "GET",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json"
    },
    body: options.body
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || "Request failed");
  }

  return data;
}

function showAuth() {
  authSection.hidden = false;
  taskSection.hidden = true;
}

function showDashboard() {
  authSection.hidden = true;
  taskSection.hidden = false;
  loadTasks();
}

switchAuth.addEventListener("click", function () {
  isLogin = !isLogin;

  authTitle.textContent = isLogin ? "Welcome Back" : "Create Account";
  authButton.textContent = isLogin ? "Login" : "Register";

  nameInput.hidden = isLogin;
  nameInput.required = !isLogin;

  switchText.firstChild.textContent = isLogin
    ? "Don't have an account? "
    : "Already have an account? ";

  switchAuth.textContent = isLogin ? "Register" : "Login";
  authMessage.textContent = "";
});

authForm.addEventListener("submit", async function (event) {
  event.preventDefault();

  authMessage.textContent = "Please wait...";
  authButton.disabled = true;

  const userData = {
    name: nameInput.value.trim(),
    email: emailInput.value.trim(),
    password: passwordInput.value
  };

  try {
    const endpoint = isLogin
      ? "/api/auth/login"
      : "/api/auth/register";

    await api(endpoint, {
      method: "POST",
      body: JSON.stringify(userData)
    });

    authForm.reset();
    authMessage.textContent = "";
    showDashboard();

  } catch (error) {
    authMessage.textContent = error.message;
  } finally {
    authButton.disabled = false;
  }
});

async function loadTasks() {
  taskMessage.textContent = "Loading tasks...";

  try {
    const result = await api("/api/tasks");
tasks = Array.isArray(result) ? result : result.tasks || [];
    taskMessage.textContent = "";
    renderTasks();
  } catch (error) {
    taskMessage.textContent = error.message;
  }
}

function renderTasks() {
  taskList.replaceChildren();

  if (tasks.length === 0) {
    const message = document.createElement("p");
    message.textContent = "No tasks yet. Add your first task!";
    taskList.appendChild(message);
    return;
  }

  tasks.forEach(function (task) {
    const item = document.createElement("div");
    item.className = "task-item";

    const title = document.createElement("h3");
    title.textContent = task.title;

    if (task.completed) {
      title.classList.add("completed");
    }

    const description = document.createElement("p");
    description.textContent = task.description || "No description";

    const completeButton = document.createElement("button");
    completeButton.textContent = task.completed
      ? "Mark Pending"
      : "Complete";

    completeButton.addEventListener("click", function () {
      updateTask(task, !task.completed);
    });

    const deleteButton = document.createElement("button");
    deleteButton.textContent = "Delete";
    deleteButton.style.background = "#dc2626";

    deleteButton.addEventListener("click", function () {
      deleteTask(task.id);
    });

    item.appendChild(title);
    item.appendChild(description);
    item.appendChild(completeButton);
    item.appendChild(deleteButton);

    taskList.appendChild(item);
  });
}

taskForm.addEventListener("submit", async function (event) {
  event.preventDefault();

  taskMessage.textContent = "Adding task...";

  try {
    await api("/api/tasks", {
      method: "POST",
      body: JSON.stringify({
        title: taskTitleInput.value.trim(),
        description: taskDescriptionInput.value.trim()
      })
    });

    taskForm.reset();
    await loadTasks();

  } catch (error) {
    taskMessage.textContent = error.message;
  }
});

async function updateTask(task, completed) {
  try {
    await api("/api/tasks/" + task.id, {
      method: "PUT",
      body: JSON.stringify({
        title: task.title,
        description: task.description,
        completed: completed
      })
    });

    await loadTasks();

  } catch (error) {
    taskMessage.textContent = error.message;
  }
}

async function deleteTask(id) {
  try {
    await api("/api/tasks/" + id, {
      method: "DELETE"
    });

    await loadTasks();

  } catch (error) {
    taskMessage.textContent = error.message;
  }
}

document.getElementById("logoutButton").addEventListener("click", async function () {
  try {
    await api("/api/auth/logout", {
      method: "POST"
    });

    tasks = [];
    taskList.replaceChildren();
    showAuth();

  } catch (error) {
    taskMessage.textContent = error.message;
  }
});

async function checkSession() {
  try {
    await api("/api/auth/me");
    showDashboard();
  } catch (error) {
    showAuth();
  }
}

checkSession();