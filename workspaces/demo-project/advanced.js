const users = ["Anurag", "Rahul"];

const getUsers = async (limit) => {
  return users.slice(0, limit);
};

class UserService {
  findUser(id) {
    return users.find((user) => user.id === id);
  }
}

module.exports = { getUsers, UserService };